package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

type gitBranch struct {
	Ref    string `json:"ref"`
	Name   string `json:"name"`
	Remote string `json:"remote,omitempty"`
}

type gitBranchList struct {
	Root     string      `json:"root"`
	Current  string      `json:"current"`
	Version  string      `json:"version"`
	Dirty    bool        `json:"dirty"`
	Blocked  bool        `json:"blocked"`
	Branches []gitBranch `json:"branches"`
}

// Only use locally known refs. Opening a composer never contacts a remote.
func (b *Board) GitBranches(ctx context.Context, cwd string) (gitBranchList, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	var list gitBranchList
	if svnRoot(cwd) != "" {
		return list, nil
	}
	s, err := b.gitStatus(ctx, cwd)
	if errors.Is(err, errNotGitRepo) {
		return list, nil
	}
	if err != nil {
		return list, err
	}
	list.Root = s.Root
	list.Current = s.Branch
	list.Dirty = len(s.Files) > 0
	list.Blocked = s.Operation != ""
	for _, f := range s.Files {
		if f.Kind == "U" {
			list.Blocked = true
		}
	}
	raw, err := runGit(ctx, s.Root, "", 8<<20, "for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)", "refs/heads", "refs/remotes")
	if err != nil {
		return list, err
	}
	remotes := ""
	if strings.Contains(raw, "refs/remotes/") {
		remotes, err = runGit(ctx, s.Root, "", 65536, "remote")
		if err != nil {
			return list, err
		}
	}
	// Revalidate both the checkout and branch tips before switching. In
	// particular, do not turn an outdated remote choice into a local switch.
	list.Version = fmt.Sprintf("%x", sha256.Sum256([]byte(s.Root+"\x00"+s.Version+"\x00"+raw+"\x00"+remotes)))
	list.Branches = []gitBranch{}
	local := map[string]bool{s.Branch: true}
	names := strings.Fields(remotes)
	// Default refname order places refs/heads before refs/remotes.
	for line := range strings.Lines(raw) {
		parts := strings.Split(strings.TrimRight(line, "\r\n"), "\x00")
		if len(parts) != 3 || parts[2] != "" || !utf8.ValidString(parts[0]) {
			continue
		}
		branch := gitBranch{Ref: parts[0]}
		if name, ok := strings.CutPrefix(branch.Ref, "refs/heads/"); ok {
			if name == s.Branch {
				continue
			}
			local[name] = true
			branch.Name = name
		} else if path, ok := strings.CutPrefix(branch.Ref, "refs/remotes/"); ok {
			for _, remote := range names {
				if name, ok := strings.CutPrefix(path, remote+"/"); ok && len(remote) > len(branch.Remote) {
					branch.Remote, branch.Name = remote, name
				}
			}
			if local[branch.Name] {
				continue
			}
		}
		if branch.Name != "" && !strings.HasPrefix(branch.Name, "-") {
			list.Branches = append(list.Branches, branch)
		}
	}
	return list, nil
}

var errGitSwitchDirty = errors.New("工作区有未提交的更改，请先提交全部更改再切换分支")

func (b *Board) GitSwitch(ctx context.Context, cwd, version, ref string) error {
	if !b.gitWrite.TryLock() {
		return errGitBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	list, err := b.GitBranches(ctx, cwd)
	if err != nil {
		return err
	}
	if list.Blocked {
		return errors.New("请先解决冲突并完成或中止当前 Git 操作")
	}
	// Git itself permits carrying unrelated edits across branches. Enforce a
	// clean index and worktree even when the menu predates a newly created file.
	if list.Dirty {
		return errGitSwitchDirty
	}
	if list.Root == "" || list.Version != version {
		return errors.New("分支或工作区已变化，请重新选择分支")
	}
	for _, branch := range list.Branches {
		if branch.Ref != ref {
			continue
		}
		// No force, merge, stash or reset. Git refuses overlapping changes,
		// branches in use by another worktree, and even ignored file collisions.
		args := []string{"switch", "-q", "--no-guess", "--no-overwrite-ignore", "--no-recurse-submodules"}
		if branch.Remote == "" {
			args = append(args, "--", branch.Name)
		} else {
			args = append(args, "--track", "-c", branch.Name, "--", branch.Ref)
		}
		_, err = runGit(ctx, list.Root, "", 65536, args...)
		if err != nil && strings.Contains(err.Error(), "would be overwritten by checkout") {
			return fmt.Errorf("切换会覆盖本地文件，请先处理这些修改。\n%w", err)
		}
		return err
	}
	return errors.New("目标分支不存在或已变化，请重新选择")
}
