package main

import (
	"context"
	"crypto/rand"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"
)

// Both paths use repository-relative slash separators. A trailing slash
// means the user picked the whole directory, including collapsed tree levels.
func ignorePattern(s gitStatus, target, dir string) (string, error) {
	if s.Operation != "" {
		return "", errGitOperation
	}
	bad := errors.New("请选择变更树中的路径和它的上级目录")
	path := strings.TrimSuffix(target, "/")
	if !fs.ValidPath(path) || path == "." || !filepath.IsLocal(path) ||
		strings.ContainsAny(target, "\\\r\n\x00") || !strings.HasPrefix(target, dir) ||
		(dir != "" && (!strings.HasSuffix(dir, "/") || dir == target)) {
		return "", bad
	}
	for _, part := range strings.Split(path, "/") {
		if strings.EqualFold(part, ".git") {
			return "", bad
		}
	}
	for _, f := range s.Files {
		if f.Blocked != "" || !(f.Path == target || strings.HasSuffix(target, "/") && strings.HasPrefix(f.Path, target)) {
			continue
		}
		// Anchor the literal rule at the selected .gitignore, not at every
		// descendant with the same basename.
		tail := strings.TrimPrefix(target, dir)
		trimmed := strings.TrimRight(tail, " ")
		escaped := strings.NewReplacer("*", "\\*", "?", "\\?", "[", "\\[", "]", "\\]").Replace(trimmed)
		return "/" + escaped + strings.Repeat("\\ ", len(tail)-len(trimmed)), nil
	}
	return "", bad
}

func readIgnore(root *os.Root, path string) (string, fs.FileMode, error) {
	info, err := root.Lstat(path)
	if os.IsNotExist(err) {
		return "", 0, nil
	}
	if err != nil {
		return "", 0, err
	}
	if !info.Mode().IsRegular() || info.Size() > 8<<20 {
		return "", 0, errors.New("只能修改不超过 8 MB 的普通 .gitignore 文件")
	}
	data, err := root.ReadFile(path)
	if err != nil {
		return "", 0, err
	}
	text := string(data)
	if !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
		return "", 0, errors.New(".gitignore 不是 UTF-8 文本，未修改")
	}
	return text, info.Mode().Perm(), nil
}

func (b *Board) GitIgnore(ctx context.Context, cwd, version, target, dir string) (bool, error) {
	if !b.gitWrite.TryLock() {
		return false, errGitBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return false, err
	}
	pattern, err := ignorePattern(s, target, dir)
	if err != nil {
		return false, err
	}
	root, err := os.OpenRoot(s.Root)
	if err != nil {
		return false, err
	}
	defer root.Close()
	path := dir + ".gitignore"
	for parent := filepath.Dir(path); parent != "."; parent = filepath.Dir(parent) {
		if info, err := root.Lstat(parent); err != nil || !info.IsDir() {
			return false, errors.New("忽略文件的上级目录不存在或是链接")
		}
	}
	old, mode, err := readIgnore(root, path)
	if err != nil {
		return false, err
	}
	for line := range strings.SplitSeq(strings.TrimPrefix(old, "\uFEFF"), "\n") {
		if strings.TrimSuffix(line, "\r") == pattern {
			return false, nil
		}
	}
	eol := "\n"
	if strings.Contains(old, "\r\n") {
		eol = "\r\n"
	}
	text := old
	if text != "" && text != "\uFEFF" && !strings.HasSuffix(text, "\n") {
		text += eol
	}
	// Replace through a sibling file. Never append through a hard link or
	// overwrite a file that changed while we prepared the new contents.
	perm := mode
	if perm == 0 {
		perm = 0644
	}
	tmp := dir + ".codepaw-" + rand.Text() + ".tmp"
	file, err := root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, perm)
	if err != nil {
		return false, err
	}
	defer root.Remove(tmp)
	_, err = file.WriteString(text + pattern + eol)
	closeErr := file.Close()
	if err != nil {
		return false, err
	}
	if closeErr != nil {
		return false, closeErr
	}
	if now, current, err := readIgnore(root, path); err != nil || now != old || current != mode {
		return false, errors.New(".gitignore 已变化，请刷新后重试")
	}
	if err := root.Rename(tmp, path); err != nil {
		return false, err
	}
	return true, nil
}
