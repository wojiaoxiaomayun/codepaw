package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/egoist/mygo"
)

func TestUserDataFolders(t *testing.T) {
	previous := mygo.App.Name()
	mygo.App.SetName(displayName)
	t.Cleanup(func() { mygo.App.SetName(previous) })
	root := t.TempDir()
	local, roaming := filepath.Join(root, "Local"), filepath.Join(root, "Roaming")
	t.Setenv("LOCALAPPDATA", local)
	t.Setenv("APPDATA", roaming)
	for _, dir := range []string{"first install", "换个目录"} {
		install := filepath.Join(root, dir)
		mustOK(t, os.Mkdir(install, 0700))
		t.Chdir(install)
		for name, base := range map[string]string{"workspace": local, "config": roaming} {
			path, err := dataFolder(name)
			mustOK(t, err)
			if path != filepath.Join(base, "CodePaw") {
				t.Fatalf("unexpected %s folder: %q", name, path)
			}
			if info, err := os.Stat(path); err != nil || !info.IsDir() {
				t.Fatalf("missing %s folder: %v", name, err)
			}
		}
	}
	if _, err := dataFolder(root); err == nil {
		t.Fatal("accepted a path from the webview")
	}
}
