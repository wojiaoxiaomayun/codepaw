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

func TestSetupWorkspace(t *testing.T) {
	cache := t.TempDir()
	mygo.App.SetPath(mygo.PathCache, cache)
	t.Cleanup(func() { mygo.App.SetPath(mygo.PathCache, "") })
	file := filepath.Join(t.TempDir(), "workspace-location.json")
	program := filepath.Join(t.TempDir(), "程序")
	dest := filepath.Join(t.TempDir(), "新目录", "工作区 🐈")
	original, err := setupWorkspace(file, nil)
	mustOK(t, err)
	if original != cache {
		t.Fatal(original)
	}
	choose := func(mode, from, to string) error {
		_, err := setupWorkspace(file, []string{mode, from, to, program})
		return err
	}
	mustOK(t, choose("check", cache, dest))
	for _, path := range []string{dest, file} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatal("selection committed before install", path)
		}
	}
	mustOK(t, choose("apply", cache, dest))
	before := configuredBoard(t, file)
	if before.store.dir != dest {
		t.Fatal(before.store.dir)
	}
	mustOK(t, before.SaveResource(resource{ID: "saved", Name: "测试资料", Text: "保留原文"}))
	before.closeStore()
	mustOK(t, choose("apply", dest, dest))
	next := t.TempDir()
	if choose("apply", cache, next) == nil {
		t.Fatal("accepted stale selection")
	}
	mustOK(t, choose("apply", dest, next))
	planned, err := setupWorkspace(file, nil)
	mustOK(t, err)
	if planned != next || choose("apply", next, t.TempDir()) == nil {
		t.Fatal("pending move was lost")
	}
	after := configuredBoard(t, file)
	if after.store.dir != next || latestResource(t, after, "saved").Text != "保留原文" {
		t.Fatal("migration lost user data")
	}
	if _, err := os.Stat(filepath.Join(dest, "codepaw.db")); err != nil {
		t.Fatal("original database removed", err)
	}
}

func TestSetupWorkspaceGuards(t *testing.T) {
	current, program := t.TempDir(), t.TempDir()
	file := filepath.Join(t.TempDir(), "workspace-location.json")
	mustOK(t, (workspacePaths{Current: current}).save(file))
	apply := func(path string) error {
		_, err := setupWorkspace(file, []string{"apply", current, path, program})
		return err
	}
	if apply(t.TempDir()) == nil {
		t.Fatal("missing configured database treated as a new installation")
	}
	testBoard(t, current).closeStore()
	busy := t.TempDir()
	mustOK(t, os.WriteFile(filepath.Join(busy, "keep"), []byte("keep"), 0600))
	for _, path := range []string{
		"", "relative", filepath.VolumeName(current) + string(filepath.Separator), busy, program,
		filepath.Join(program, "data"), filepath.Join(current, "child"), filepath.Dir(file),
	} {
		if apply(path) == nil {
			t.Fatal("accepted invalid destination", path)
		}
	}
	paths, err := readWorkspacePaths(file)
	mustOK(t, err)
	if paths.Current != current || paths.Pending != "" {
		t.Fatal("invalid target changed the workspace", paths)
	}
}
