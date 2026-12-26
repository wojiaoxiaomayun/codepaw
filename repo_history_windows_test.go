package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

func TestGitHistoryShortPath(t *testing.T) {
	root := newGitFixture(t)
	child := filepath.Join(root, "child")
	mustOK(t, os.Mkdir(child, 0700))
	if _, err := historyRoot(t.Context(), child, "git"); err == nil {
		t.Fatal("accepted a subdirectory as the repository root")
	}

	path, err := windows.UTF16PtrFromString(root)
	mustOK(t, err)
	buf := make([]uint16, 32768)
	n, err := windows.GetShortPathName(path, &buf[0], uint32(len(buf)))
	mustOK(t, err)
	short := windows.UTF16ToString(buf[:n])
	if strings.EqualFold(short, root) {
		t.Skip("no distinct 8.3 path on this volume")
	}
	_, err = historyRoot(t.Context(), short, "git")
	mustOK(t, err)
}
