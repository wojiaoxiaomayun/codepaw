package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type gitConflict struct {
	Text          string `json:"text"`
	Stamp         string `json:"stamp"`
	Note          string `json:"note"`
	OursDeleted   bool   `json:"oursDeleted"`
	TheirsDeleted bool   `json:"theirsDeleted"`
	Missing       bool   `json:"missing"`
	mode          os.FileMode
}

const conflictLimit = 1 << 20

var conflictMarker = regexp.MustCompile(`(?m)^(?:<{7,}|>{7,}|\|{7,})([ \t\r]|$)`)

func readConflict(root *os.Root, f gitFile) (gitConflict, error) {
	var c gitConflict
	if f.Kind != "U" {
		return c, errors.New("该文件没有待处理冲突")
	}
	for _, mode := range []string{f.ours, f.theirs} {
		if f.SVN == nil && mode != "100644" && mode != "100755" && mode != "000000" {
			return c, errors.New("链接或子模块冲突，请在外部 Git 中处理后刷新")
		}
	}
	c.OursDeleted = f.ours == "000000"
	c.TheirsDeleted = f.theirs == "000000"
	info, err := root.Lstat(f.Path)
	if os.IsNotExist(err) {
		c.Missing = true
		c.Stamp = "deleted"
		c.Note = "工作区文件已删除"
		return c, nil
	}
	if err != nil {
		return c, err
	}
	if !info.Mode().IsRegular() || info.Size() > 64<<20 {
		return c, errors.New("特殊文件或文件超过 64 MB，请在外部 Git 中处理后刷新")
	}
	c.mode = info.Mode()
	file, err := root.Open(f.Path)
	if err != nil {
		return c, err
	}
	defer file.Close()
	h := sha256.New()
	fmt.Fprint(h, info.Mode())
	reader := io.TeeReader(io.LimitReader(file, 64<<20+1), h)
	if info.Size() > conflictLimit {
		if n, err := io.Copy(io.Discard, reader); err != nil {
			return c, err
		} else if n != info.Size() {
			return c, errConflictChanged
		}
		c.Note = "文件超过 1 MB，请选择整个文件版本或在外部编辑"
	} else {
		data, err := io.ReadAll(io.LimitReader(reader, conflictLimit+1))
		if err != nil {
			return c, err
		}
		if int64(len(data)) != info.Size() {
			return c, errConflictChanged
		}
		if !utf8.Valid(data) || strings.Contains(string(data), "\x00") {
			c.Note = "二进制或非 UTF-8 文件，请选择整个文件版本或在外部编辑"
		} else {
			c.Text = string(data)
		}
	}
	c.Stamp = fmt.Sprintf("%x", h.Sum(nil))
	return c, nil
}

var errConflictChanged = errors.New("冲突文件已在外部更改，请重新载入后再处理")

func (b *Board) GitConflict(ctx context.Context, cwd, version, path string) (gitConflict, error) {
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return gitConflict{}, err
	}
	f, err := s.find(path, false)
	if err != nil {
		return gitConflict{}, err
	}
	root, err := os.OpenRoot(s.Root)
	if err != nil {
		return gitConflict{}, err
	}
	defer root.Close()
	return readConflict(root, f)
}

// Write alongside the original, then replace it in one rename. Never
// truncate a working file (which might also be a hard link) in place.
func saveResolution(root *os.Root, f gitFile, c gitConflict, text string) error {
	if c.Note != "" || !utf8.ValidString(text) || len(text) > 2*conflictLimit || strings.ContainsRune(text, 0) {
		return errors.New("合并结果无法作为文本保存")
	}
	if conflictMarker.MatchString(text) {
		return errors.New("合并结果仍有冲突标记，请处理后再保存")
	}
	if strings.Contains(c.Text, "\r\n") && !strings.Contains(strings.ReplaceAll(c.Text, "\r\n", ""), "\n") {
		text = strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\n", "\r\n")
	}
	if text == c.Text {
		return nil
	}
	name := filepath.Join(filepath.Dir(f.Path), ".codepaw-"+rand.Text()+".tmp")
	file, err := root.OpenFile(name, os.O_EXCL|os.O_CREATE|os.O_WRONLY, c.mode.Perm())
	if err != nil {
		return err
	}
	defer root.Remove(name)
	_, err = file.WriteString(text)
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if now, err := readConflict(root, f); err != nil || now.Stamp != c.Stamp {
		return errConflictChanged
	}
	return root.Rename(name, f.Path)
}

func (b *Board) GitResolve(ctx context.Context, cwd, version, path, stamp, choice, text string) error {
	if !b.gitWrite.TryLock() {
		return errGitBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return err
	}
	f, err := s.find(path, false)
	if err != nil {
		return err
	}
	root, err := os.OpenRoot(s.Root)
	if err != nil {
		return err
	}
	defer root.Close()
	c, err := readConflict(root, f)
	if err != nil {
		return err
	}
	if c.Stamp != stamp {
		return errConflictChanged
	}
	switch choice {
	case "result":
		if err := saveResolution(root, f, c, text); err != nil {
			return err
		}
	case "ours", "theirs":
		if choice == "ours" && c.OursDeleted || choice == "theirs" && c.TheirsDeleted {
			_, err = runGit(ctx, s.Root, "", 65536, "rm", "-q", "--", path)
			return err
		}
		if _, err = runGit(ctx, s.Root, "", 65536, "checkout", "--"+choice, "--", path); err != nil {
			return err
		}
	case "worktree":
		if conflictMarker.MatchString(c.Text) {
			return errors.New("工作区仍有冲突标记")
		}
	default:
		return errors.New("未知的冲突处理方式")
	}
	_, err = runGit(ctx, s.Root, "", 65536, "add", "--", path)
	return err
}

func (b *Board) GitMerge(ctx context.Context, cwd, version, action, message string) error {
	if !b.gitWrite.TryLock() {
		return errGitBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return err
	}
	if s.Operation != "MERGE_HEAD" {
		return errors.New("没有进行中的合并")
	}
	switch action {
	case "abort":
		_, err = runGit(ctx, s.Root, "", 1<<20, "merge", "--abort")
	case "finish":
		for _, f := range s.Files {
			if f.Kind == "U" {
				return errors.New("请先解决全部文件冲突")
			}
		}
		// Choosing our side for every conflict can leave an empty index diff.
		// A merge commit is still required to record the second parent.
		message = strings.TrimSpace(message)
		if message == "" {
			_, err = runGit(ctx, s.Root, "", 1<<20, "commit", "--no-edit", "-q")
		} else if strings.ContainsRune(message, 0) || len(message) > 64<<10 {
			return errors.New("请输入有效的合并说明")
		} else {
			_, err = runGit(ctx, s.Root, message+"\n", 1<<20, "commit", "-q", "-F", "-")
		}
	default:
		return errors.New("不支持的合并操作")
	}
	return err
}
