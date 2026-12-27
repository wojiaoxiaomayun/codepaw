package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func TestWorkspaceWaitsForBrowser(t *testing.T) {
	old, dest := t.TempDir(), t.TempDir()
	lock := cacheFixture(t, old, "WebView2/EBWebView/lockfile")
	path, err := windows.UTF16PtrFromString(lock)
	mustOK(t, err)
	handle, err := windows.CreateFile(path, windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, 0, 0)
	mustOK(t, err)
	done := make(chan error, 1)
	go func() { done <- stageWebView(old, dest) }()
	select {
	case e := <-done:
		windows.CloseHandle(handle)
		t.Fatalf("copied an active browser profile: %v", e)
	case <-time.After(200 * time.Millisecond):
	}
	seedWebViewState(t, old)
	mustOK(t, windows.CloseHandle(handle))
	mustOK(t, <-done)
	checkWebViewState(t, dest)
}

func TestWorkspacePreviousCache(t *testing.T) {
	current, old := t.TempDir(), t.TempDir()
	file := filepath.Join(t.TempDir(), "location.json")
	b := testBoard(t, current)
	b.store.locationFile = file
	seedWebViewState(t, current)
	seedWebViewState(t, old)
	cacheFixture(t, old, "codepaw.db")
	paths := workspacePaths{Current: current, Previous: old}
	mustOK(t, paths.save(file))
	preserved := []string{"codepaw.db", "Skills/example/SKILL.md", "attachments/image", "Temp/example",
		profilePath + "Local Storage/leveldb/000001.log", profilePath + "IndexedDB/data/0001.ldb",
		profilePath + "Cache Important/data", "codex-runtime/custom/codex.exe", "codex-runtime/1.2.3.4/user.txt"}
	for _, name := range preserved {
		cacheFixture(t, old, name)
	}
	// A directory link inside an otherwise valid cache must not redirect deletion.
	_ = os.Symlink(filepath.Join(current, profilePath, "Cache"), filepath.Join(old, profilePath, "Cache", "linked"))
	preview, err := b.PreviousCache(false)
	mustOK(t, err)
	if preview.Files != 4 || preview.Bytes != 16 || preview.Skipped != 0 {
		t.Fatal(preview)
	}
	deleted, err := b.PreviousCache(true)
	mustOK(t, err)
	if deleted != preview {
		t.Fatal("deleted unexpected files", deleted)
	}
	empty, err := b.PreviousCache(false)
	mustOK(t, err)
	if empty.Files != 0 {
		t.Fatal(empty)
	}
	for _, name := range preserved {
		if _, err := os.Stat(filepath.Join(old, name)); err != nil {
			t.Fatal(err)
		}
	}
	for _, path := range []string{current, filepath.Join(current, "nested"), filepath.Dir(current)} {
		paths.Previous = path
		mustOK(t, paths.save(file))
		if _, err := b.PreviousCache(true); err == nil {
			t.Fatal("accepted overlapping path", path)
		}
	}
	if _, err := os.Stat(filepath.Join(current, profilePath, "Cache/Cache_Data/f_123")); err != nil {
		t.Fatal(err)
	}
}
