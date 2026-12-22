package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
)

var (
	errGitBusy      = errors.New("已有 Git 写入操作正在进行，请稍后刷新")
	errGitOperation = errors.New("仓库有未完成的 Git 操作，请先完成或中止该操作")
	errGitChanged   = errors.New("分支或上游已改变，请刷新后重新确认")
)

type gitTracking struct {
	remote, source, target string
}

type gitCounts struct {
	Ahead  int `json:"ahead"`
	Behind int `json:"behind"`
}

// Ask Git for the exact ref mapping. Neither a remote name nor a branch
// name can be recovered reliably by splitting "upstream" at a slash.
func trackingBranch(ctx context.Context, s gitStatus) (gitTracking, error) {
	var t gitTracking
	if s.Upstream == "" {
		return t, errors.New("当前分支没有远程上游")
	}
	local := "refs/heads/" + s.Branch
	out, err := runGit(ctx, s.Root, "", 65536, "for-each-ref", "--format=%(refname)%00%(upstream)%00%(upstream:remotename)%00%(upstream:remoteref)", local)
	if err != nil {
		return t, err
	}
	fields := strings.Split(strings.TrimSpace(out), "\x00")
	if len(fields) != 4 || fields[0] != local || !strings.HasPrefix(fields[1], "refs/remotes/") ||
		fields[2] == "" || fields[2] == "." || !strings.HasPrefix(fields[3], "refs/heads/") {
		return t, errors.New("当前分支未跟踪可同步的远程分支")
	}
	return gitTracking{remote: fields[2], source: fields[3], target: fields[1]}, nil
}

func (b *Board) fetchUpstream(ctx context.Context, s gitStatus) (gitStatus, gitTracking, error) {
	t, err := trackingBranch(ctx, s)
	if err != nil {
		return s, t, err
	}
	// Fetch just this ref. Do not touch the working tree, tags, FETCH_HEAD or
	// destination refs from custom fetch rules.
	_, err = runGit(ctx, s.Root, "", 65536, "fetch", "--quiet", "--no-prune", "--no-tags", "--no-auto-maintenance", "--no-recurse-submodules", "--no-write-fetch-head", "--refmap=", "--", t.remote, t.source+":"+t.target)
	if err != nil {
		return s, t, err
	}
	next, err := b.GitStatus(ctx, s.Root)
	if err == nil && (next.Branch != s.Branch || next.Upstream != s.Upstream) {
		err = errGitChanged
	}
	return next, t, err
}

func (b *Board) GitCheckRemote(ctx context.Context, cwd, branch, upstream string) (gitCounts, error) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	s, err := b.GitStatus(ctx, cwd)
	if err != nil {
		return gitCounts{}, err
	}
	if branch != s.Branch || upstream != s.Upstream {
		return gitCounts{}, errGitChanged
	}
	next, _, err := b.fetchUpstream(ctx, s)
	if err != nil {
		return gitCounts{}, err
	}
	if next.head != s.head {
		return gitCounts{}, errGitChanged
	}
	return gitCounts{next.Ahead, next.Behind}, nil
}

// A local commit may succeed before a merge or push fails. Report it
// separately so the UI never invites the user to commit the same work twice.
type gitSyncResult struct {
	Commit   string `json:"commit,omitempty"`
	Merged   bool   `json:"merged,omitempty"`
	Pushed   bool   `json:"pushed,omitempty"`
	Conflict bool   `json:"conflict,omitempty"`
	Problem  string `json:"problem,omitempty"`
}

func (r gitSyncResult) failed(err error) (gitSyncResult, error) {
	r.Problem = err.Error()
	return r, nil
}

func (b *Board) GitSync(ctx context.Context, cwd, version, mode, message string) (gitSyncResult, error) {
	var result gitSyncResult
	if !b.gitWrite.TryLock() {
		return result, errGitBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	commit := mode == "commitUpdate" || mode == "commitPush" || mode == "commitSync"
	push := mode == "commitPush" || mode == "commitSync" || mode == "sync"
	if !commit && mode != "sync" && mode != "pull" {
		return result, errors.New("不支持的同步操作")
	}
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return result, err
	}
	if s.Operation != "" {
		return result, errGitOperation
	}
	for _, f := range s.Files {
		if f.Kind == "U" {
			return result, errors.New("请先解决冲突")
		}
		if !commit && f.Staged {
			return result, errors.New("请先提交或取消暂存，避免合并其他改动")
		}
	}
	next, t, err := b.fetchUpstream(ctx, s)
	if err != nil {
		return result, err
	}
	if next.Version != version {
		return result, errGitChanged
	}
	if mode == "commitPush" && next.Behind > 0 {
		return result, errors.New("远程有新提交，请选择「提交并同步」自动合并")
	}
	target, err := runGit(ctx, s.Root, "", 256, "rev-parse", "--verify", t.target+"^{commit}")
	if err != nil {
		return result, err
	}
	target = strings.TrimSpace(target)
	// Snapshot the selected index as an ordinary commit before merging.
	// This leaves the local work reachable even on conflict or merge --abort.
	if commit {
		result.Commit, err = b.commitGit(ctx, s.Root, version, message)
		if err != nil {
			return result, err
		}
		next, err = b.GitStatus(ctx, s.Root)
		if err != nil {
			return result.failed(err)
		}
		if result.Commit == "" || !strings.HasPrefix(next.head, result.Commit) {
			return result.failed(errGitChanged)
		}
	}
	if s.Branch != next.Branch || next.Operation != "" || next.Upstream != s.Upstream {
		return result.failed(errGitChanged)
	}
	if next.Behind > 0 {
		if mode == "commitPush" {
			return result.failed(errGitChanged)
		}
		for _, f := range next.Files {
			if f.Staged || f.Kind == "U" {
				return result.failed(errors.New("暂存区已变化，已暂停合并"))
			}
		}
		_, err = runGit(ctx, s.Root, "", 1<<20, "merge", "--quiet", "--no-edit", "--ff", "--no-autostash", "--no-overwrite-ignore", "-m", "Merge "+s.Upstream+" into "+s.Branch, "--", target)
		if err != nil {
			if now, e := b.GitStatus(ctx, s.Root); e == nil {
				for _, f := range now.Files {
					if f.Kind == "U" {
						result.Conflict = true
						return result, nil
					}
				}
			}
			return result.failed(err)
		}
		result.Merged = true
		before := next.head
		next, err = b.GitStatus(ctx, s.Root)
		if err != nil {
			return result.failed(err)
		}
		if next.head != target {
			parents, e := runGit(ctx, s.Root, "", 256, "show", "-s", "--format=%P", next.head)
			if e != nil || strings.TrimSpace(parents) != before+" "+target {
				return result.failed(errGitChanged)
			}
		}
	}
	if !push || next.Ahead == 0 {
		return result, nil
	}
	if next.Operation != "" || next.Branch != s.Branch || next.Upstream != s.Upstream || next.Behind > 0 {
		return result.failed(errGitChanged)
	}
	current, err := trackingBranch(ctx, next)
	if err != nil || current != t {
		return result.failed(errGitChanged)
	}
	// Pin the source to the verified commit even if someone switches branches.
	// No force, implicit push refspecs, tags or recursive submodule pushes.
	_, err = runGit(ctx, s.Root, "", 65536, "push", "--quiet", "--no-follow-tags", "--recurse-submodules=no", "--", t.remote, fmt.Sprintf("%s:%s", next.head, t.source))
	if err != nil {
		return result.failed(err)
	}
	result.Pushed = true
	return result, nil
}
