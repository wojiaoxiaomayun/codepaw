package main

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestTemporaryWorkspaceIsolation(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "工作区")
	b := testBoard(t, dir)
	before, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	if before.TemporaryRoot != filepath.Join(dir, "TemporarySessions") {
		t.Fatal("invalid temporary root")
	}
	if _, err := os.Stat(before.TemporaryRoot); !os.IsNotExist(err) {
		t.Fatal("created empty root during startup")
	}
	const n = 12
	paths := make([]string, n)
	var wg sync.WaitGroup
	for i := range paths {
		wg.Go(func() {
			path, err := b.NewTemporaryWorkspace()
			if err != nil {
				t.Error(err)
				return
			}
			paths[i] = path
		})
	}
	wg.Wait()
	seen := map[string]bool{}
	for _, path := range paths {
		if filepath.Dir(path) != before.TemporaryRoot || !filepath.IsAbs(path) || seen[path] {
			t.Fatal("shared directory", path)
		}
		seen[path] = true
		entries, err := os.ReadDir(path)
		mustOK(t, err)
		if len(entries) != 0 {
			t.Fatal("unexpected files in new workspace")
		}
		mustOK(t, os.WriteFile(filepath.Join(path, "output.txt"), []byte(path), 0600))
	}
	after, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	if before.Version != after.Version || len(after.Records["tasks"]) != 0 {
		t.Fatal("registered temporary directories in workspace records")
	}
	b.closeStore()
	reopened := testBoard(t, dir)
	snapshot, err := reopened.WorkspaceChanges(0)
	mustOK(t, err)
	if snapshot.TemporaryRoot != before.TemporaryRoot {
		t.Fatal("changed root after restart")
	}
	for path := range seen {
		data, err := os.ReadFile(filepath.Join(path, "output.txt"))
		mustOK(t, err)
		if string(data) != path {
			t.Fatal("overwrote generated files")
		}
	}
}

func TestTemporaryWorkspaceCreationError(t *testing.T) {
	b := testBoard(t, t.TempDir())
	mustOK(t, os.WriteFile(b.store.temporaryRoot(), []byte("keep"), 0600))
	if cwd, err := b.NewTemporaryWorkspace(); err == nil || cwd != "" {
		t.Fatal("unexpected fallback directory")
	}
	data, err := os.ReadFile(b.store.temporaryRoot())
	mustOK(t, err)
	if string(data) != "keep" {
		t.Fatal("overwrote existing file")
	}
}
