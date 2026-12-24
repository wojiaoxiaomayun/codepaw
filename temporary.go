package main

import (
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// A temporary chat has a durable cwd but no project or task registration.
// The directory is retained for follow-up messages and generated files.
func (s *workspaceStore) temporaryRoot() string {
	return filepath.Join(s.dir, "TemporarySessions")
}

func (b *Board) NewTemporaryWorkspace() (string, error) {
	s, err := b.library()
	if err != nil {
		return "", err
	}
	root := s.temporaryRoot()
	if err = os.MkdirAll(root, 0700); err != nil {
		return "", fmt.Errorf("无法创建临时会话根目录: %w", err)
	}
	path, err := os.MkdirTemp(root, time.Now().Format("20060102-150405-"))
	if err != nil {
		return "", fmt.Errorf("无法创建临时会话目录: %w", err)
	}
	return path, nil
}
