package main

import (
	"context"
	"crypto/sha256"
	"encoding/xml"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

var errSvnBusy = errors.New("已有版本控制操作正在进行，请稍后刷新")

func svnSelection(s gitStatus, paths []string, revert bool) ([]gitFile, error) {
	if len(paths) == 0 {
		return nil, errors.New("请先勾选变更")
	}
	available := make(map[string]gitFile, len(s.Files))
	for _, f := range s.Files {
		if !revert && f.Kind == "U" {
			return nil, errors.New("请先处理 SVN 冲突")
		}
		if f.Blocked == "" && (!revert || f.Discardable) && f.Kind != "U" && !(f.SVN.Dir && f.Kind == "?") {
			available[f.Path] = f
		}
	}
	var files []gitFile
	selected := make(map[string]bool)
	for _, p := range paths {
		f, ok := available[p]
		if !ok || selected[p] {
			return nil, errSvnChanged
		}
		selected[p] = true
		files = append(files, f)
	}
	// A newly added parent must be explicitly listed in the confirmation.
	// Never add a directory recursively to make a failed commit work.
	if !revert {
		for _, p := range paths {
			for dir := filepath.Dir(p); dir != "."; dir = filepath.Dir(dir) {
				parent := filepath.ToSlash(dir)
				if available[parent].Kind == "A" && !selected[parent] {
					return nil, fmt.Errorf("请同时勾选新增目录 %s", parent)
				}
			}
		}
	}
	return files, nil
}

// Reuse the byte-level confirmation check for regular files. The status
// version also covers directory properties and missing/deleted paths.
func svnStamp(ctx context.Context, s gitStatus, files []gitFile, revert bool) (string, error) {
	var paths []string
	h := sha256.New()
	fmt.Fprintf(h, "%q %t\n", s.Version, revert)
	s.Files = nil
	for _, f := range files {
		fmt.Fprintf(h, "%s %q\n", f.Kind, f.Path)
		if f.SVN.Dir {
			continue
		}
		f.Discardable = true
		if f.Kind != "D" {
			f.Kind = "M"
		}
		paths = append(paths, f.Path)
		s.Files = append(s.Files, f)
	}
	s.Version = fmt.Sprintf("%x", h.Sum(nil))
	if len(paths) == 0 {
		return s.Version, nil
	}
	return discardStamp(ctx, s, paths)
}

func (b *Board) SvnStamp(ctx context.Context, root, version string, paths []string, revert bool) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	s, err := checkedSvnStatus(ctx, root, version)
	if err != nil {
		return "", err
	}
	files, err := svnSelection(s, paths, revert)
	if err != nil {
		return "", err
	}
	return svnStamp(ctx, s, files, revert)
}

// Use one commit even for large selections. --targets reads one local path
// per line. Paths containing line breaks are rejected at status parsing.
func svnTargets(ctx context.Context, root, input string, args, paths []string) error {
	if len(paths) == 0 {
		return errors.New("未选择文件")
	}
	var targets []string
	size := 0
	for _, p := range paths {
		target := svnTarget(p)
		targets = append(targets, target)
		size += len(target) + 3
	}
	if size > 24000 {
		file, err := os.CreateTemp("", "codepaw-svn-*.txt")
		if err != nil {
			return err
		}
		defer os.Remove(file.Name())
		_, err = file.WriteString(strings.Join(targets, "\n") + "\n")
		closeErr := file.Close()
		if err != nil {
			return err
		}
		if closeErr != nil {
			return closeErr
		}
		args = append(args, "--targets", file.Name())
	} else {
		args = append(append(args, "--"), targets...)
	}
	_, err := runSvn(ctx, root, input, 1<<20, args...)
	return err
}

func (b *Board) SvnCommit(ctx context.Context, root, version string, paths []string, stamp, message string) error {
	if !b.gitWrite.TryLock() {
		return errSvnBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	message = strings.TrimSpace(message)
	if message == "" || len(message) > 64<<10 || strings.ContainsRune(message, 0) {
		return errors.New("请输入有效的提交说明")
	}
	s, err := checkedSvnStatus(ctx, root, version)
	if err != nil {
		return err
	}
	files, err := svnSelection(s, paths, false)
	if err != nil {
		return err
	}
	current, err := svnStamp(ctx, s, files, false)
	if err != nil {
		return err
	}
	if current != stamp {
		return errSvnChanged
	}
	var add, remove []string
	for _, f := range files {
		if f.Kind == "?" {
			add = append(add, f.Path)
		}
		if f.SVN.Missing {
			remove = append(remove, f.Path)
		}
	}
	// Scheduling may succeed before the server rejects a commit. Preserve
	// those local changes for inspection/retry, never revert user data.
	if len(add) > 0 {
		if err = svnTargets(ctx, root, "", []string{"add", "-q", "--depth", "empty"}, add); err != nil {
			return err
		}
	}
	if len(remove) > 0 {
		if err = svnTargets(ctx, root, "", []string{"delete", "-q", "--keep-local"}, remove); err != nil {
			return err
		}
	}
	return svnTargets(ctx, root, message+"\n", []string{"commit", "-q", "--depth", "empty", "--encoding", "UTF-8", "-F", "-"}, paths)
}

func (b *Board) SvnDiscard(ctx context.Context, root, version string, paths []string, stamp string) error {
	if !b.gitWrite.TryLock() {
		return errSvnBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	s, err := checkedSvnStatus(ctx, root, version)
	if err != nil {
		return err
	}
	files, err := svnSelection(s, paths, true)
	if err != nil {
		return err
	}
	current, err := svnStamp(ctx, s, files, true)
	if err != nil {
		return err
	}
	if current != stamp {
		return errSvnChanged
	}
	return svnTargets(ctx, root, "", []string{"revert", "--depth", "empty", "-q"}, paths)
}

func (b *Board) SvnAddDirectory(ctx context.Context, root, version, path string) error {
	if !b.gitWrite.TryLock() {
		return errSvnBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	s, err := checkedSvnStatus(ctx, root, version)
	if err != nil {
		return err
	}
	f, err := s.find(path, false)
	if err != nil || f.Kind != "?" || !f.SVN.Dir || f.Blocked != "" {
		return errSvnChanged
	}
	return svnTargets(ctx, root, "", []string{"add", "--depth", "empty", "-q"}, []string{path})
}

func (b *Board) SvnUpdate(ctx context.Context, root, version string) (int, error) {
	if !b.gitWrite.TryLock() {
		return 0, errSvnBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	s, err := checkedSvnStatus(ctx, root, version)
	if err != nil {
		return 0, err
	}
	if pendingCounts(s.Files).Conflicts > 0 {
		return 0, errors.New("请先解决当前冲突")
	}
	if _, err = runSvn(ctx, root, "", 65536, "update", "--ignore-externals", "--accept", "postpone", "-q"); err != nil {
		return 0, err
	}
	// svn update may exit successfully with unresolved conflicts.
	s, err = svnStatus(ctx, root, true)
	if err != nil {
		return 0, fmt.Errorf("更新已执行，无法核对冲突，请刷新：%w", err)
	}
	return pendingCounts(s.Files).Conflicts, nil
}

func (b *Board) SvnIgnore(ctx context.Context, root, version, path string) error {
	if !b.gitWrite.TryLock() {
		return errSvnBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	s, err := checkedSvnStatus(ctx, root, version)
	if err != nil {
		return err
	}
	f, err := s.find(path, false)
	if err != nil || f.Kind != "?" || f.Blocked != "" {
		return errSvnChanged
	}
	parent := filepath.ToSlash(filepath.Dir(f.Path))
	if dir, e := s.find(parent, false); e == nil && (dir.Kind == "U" || dir.Blocked != "") {
		return errors.New("请先处理上级目录的变更")
	}
	target := svnTarget(parent)
	raw, err := runSvn(ctx, root, "", 2<<20, "proplist", "--xml", "-v", "--depth", "empty", "--", target)
	if err != nil {
		return err
	}
	var data struct {
		Props []struct {
			Name     string `xml:"name,attr"`
			Encoding string `xml:"encoding,attr"`
			Text     string `xml:",chardata"`
		} `xml:"target>property"`
	}
	if err = xml.Unmarshal([]byte(raw), &data); err != nil {
		return err
	}
	var old string
	for _, p := range data.Props {
		if p.Name == "svn:ignore" {
			if p.Encoding != "" {
				return errors.New("无法安全修改非文本 svn:ignore 属性")
			}
			old = strings.ReplaceAll(p.Text, "\r\n", "\n")
		}
	}
	// Literal glob metacharacters in the filename must not widen the rule.
	rule := strings.NewReplacer("[", "[[]", "*", "[*]", "?", "[?]").Replace(filepath.Base(f.Path))
	for line := range strings.SplitSeq(old, "\n") {
		if strings.TrimSuffix(line, "\r") == rule {
			return nil
		}
	}
	if old != "" && !strings.HasSuffix(old, "\n") {
		old += "\n"
	}
	_, err = runSvn(ctx, root, old+rule+"\n", 65536, "propset", "svn:ignore", "--encoding", "UTF-8", "-F", "-", "--", target)
	return err
}

func (b *Board) SvnMessage(ctx context.Context, root, version string, paths []string, model string) (gitDraft, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	s, err := checkedSvnStatus(ctx, root, version)
	if err != nil {
		return gitDraft{}, err
	}
	s.Files, err = svnSelection(s, paths, false)
	if err != nil {
		return gitDraft{}, err
	}
	prompt, omitted, err := gitDraftInput(ctx, s)
	if err != nil {
		return gitDraft{}, err
	}
	return b.generateCommitMessage(ctx, prompt, omitted, model)
}

func svnConflictFile(ctx context.Context, root, version, path string) (gitFile, error) {
	s, err := checkedSvnStatus(ctx, root, version)
	if err != nil {
		return gitFile{}, err
	}
	f, err := s.find(path, false)
	if err != nil || f.Kind != "U" || f.Blocked != "" || f.SVN.Dir {
		return gitFile{}, errSvnChanged
	}
	return f, nil
}

func (b *Board) SvnConflict(ctx context.Context, root, version, path string) (gitConflict, error) {
	f, err := svnConflictFile(ctx, root, version, path)
	if err != nil {
		return gitConflict{}, err
	}
	dir, err := os.OpenRoot(root)
	if err != nil {
		return gitConflict{}, err
	}
	defer dir.Close()
	return readConflict(dir, f)
}

func (b *Board) SvnResolve(ctx context.Context, root, version, path, stamp, choice, text string) error {
	if !b.gitWrite.TryLock() {
		return errSvnBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	f, err := svnConflictFile(ctx, root, version, path)
	if err != nil {
		return err
	}
	dir, err := os.OpenRoot(root)
	if err != nil {
		return err
	}
	defer dir.Close()
	c, err := readConflict(dir, f)
	if err != nil {
		return err
	}
	if c.Stamp != stamp {
		return errConflictChanged
	}
	accept := "working"
	switch choice {
	case "result":
		if err = saveResolution(dir, f, c, text); err != nil {
			return err
		}
	case "ours":
		accept = "mine-full"
	case "theirs":
		accept = "theirs-full"
	case "worktree":
		if c.Note != "" || conflictMarker.MatchString(c.Text) {
			return errors.New("请先在外部 SVN 客户端解决冲突")
		}
	default:
		return errors.New("未知的冲突处理方式")
	}
	_, err = runSvn(ctx, root, "", 65536, "resolve", "--depth", "empty", "--accept", accept, "--", svnTarget(path))
	return err
}
