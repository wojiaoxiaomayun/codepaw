package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

var errDiscardChanged = errors.New("工作区文件已变化，请刷新后重新确认撤销范围")

// Porcelain records the index object IDs, but another edit to an already
// modified file may leave the status unchanged. Check the actual bytes too.
func discardStamp(ctx context.Context, s gitStatus, paths []string) (string, error) {
	if s.Operation != "" {
		return "", errGitOperation
	}
	if len(paths) == 0 {
		return "", errors.New("没有可撤销的未暂存更改")
	}
	allowed := make(map[string]string)
	for _, f := range s.Files {
		if f.Discardable {
			allowed[f.Path] = f.Kind
		}
	}
	root, err := os.OpenRoot(s.Root)
	if err != nil {
		return "", err
	}
	defer root.Close()
	h := sha256.New()
	fmt.Fprintf(h, "%q %q\n", s.Root, s.Version)
	for _, path := range paths {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		kind, ok := allowed[path]
		if !ok {
			return "", errors.New("只能撤销已跟踪普通文件的未暂存修改或删除")
		}
		delete(allowed, path)
		// Never let a restore replace an untracked file blocking a deleted directory.
		for dir := filepath.Dir(path); dir != "."; dir = filepath.Dir(dir) {
			info, err := root.Lstat(dir)
			if os.IsNotExist(err) {
				continue
			}
			if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
				return "", errDiscardChanged
			}
		}
		fmt.Fprintf(h, "%s %q\n", kind, path)
		info, err := root.Lstat(path)
		if kind == "D" && os.IsNotExist(err) {
			continue
		}
		if err != nil || kind != "M" || !info.Mode().IsRegular() {
			return "", errDiscardChanged
		}
		file, err := root.Open(path)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(h, "%d %d\n", info.Mode(), info.Size())
		n, err := io.Copy(h, io.LimitReader(file, info.Size()+1))
		file.Close()
		if err != nil || n != info.Size() {
			return "", errDiscardChanged
		}
	}
	return fmt.Sprintf("%x", h.Sum(nil)), nil
}

func (b *Board) GitDiscardStamp(ctx context.Context, cwd, version string, paths []string) (string, error) {
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return "", err
	}
	return discardStamp(ctx, s, paths)
}

func (b *Board) GitDiscard(ctx context.Context, cwd, version string, paths []string, stamp string) error {
	if !b.gitWrite.TryLock() {
		return errGitBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return err
	}
	current, err := discardStamp(ctx, s, paths)
	if err != nil {
		return err
	}
	if stamp != current {
		return errDiscardChanged
	}
	// Restore only the confirmed literal paths, from the index (not HEAD).
	_, err = runGit(ctx, s.Root, strings.Join(paths, "\x00")+"\x00", 65536,
		"restore", "--worktree", "--pathspec-from-file=-", "--pathspec-file-nul")
	return err
}
