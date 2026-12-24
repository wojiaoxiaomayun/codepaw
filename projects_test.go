package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func projectFixture(t *testing.T, home, root, serverID string) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", sqliteDSN(filepath.Join(home, ".codex-global-state.sqlite")))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	_, err = db.Exec(`CREATE TABLE settings(scope TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(scope,key)) WITHOUT ROWID`)
	if err != nil {
		t.Fatal(err)
	}
	state := object{
		localProjects: object{
			"a": object{"id": "a", "rootPaths": []string{root}},
			"b": object{"id": "b", "rootPaths": []string{filepath.Join(home, "other", "atlas")}, "extra": "untouched"},
		},
		"project-order":       []string{"a", "b"},
		"project-appearances": object{"a": object{}, "b": "keep"},
		"thread-project-assignments": object{
			"t1": object{"projectKind": "local", "projectId": "a"},
			"t2": object{"projectKind": "local", "projectId": "b"},
			"t3": object{"projectKind": "chatgpt", "projectId": "a"},
		},
		"projectless-thread-ids": []string{"existing"},
		"unrelated":              "keep",
	}
	if serverID != "" {
		state[projectMapping] = object{"local:" + home: object{"a": serverID}}
	}
	for k, v := range state {
		raw, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec("INSERT INTO settings VALUES('global',?,?)", k, string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func desktopProjectPaths(home string) ([]string, error) {
	state, _, err := readProjectSettings(home, false)
	if err != nil {
		return nil, err
	}
	list, err := state.catalog()
	var paths []string
	for _, item := range list {
		if !item.Cloud {
			paths = append(paths, item.Path)
		}
	}
	return paths, err
}

func TestRemoveDesktopProject(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	root := filepath.Join(home, "work", "Atlas")
	db := projectFixture(t, home, root, "")
	file := filepath.Join(home, ".codex-global-state.json")
	if err := os.WriteFile(file, []byte(`{"electron-saved-workspace-roots":["stale"]}`), 0600); err != nil {
		t.Fatal(err)
	}
	b := &Board{}
	if paths, err := desktopProjectPaths(home); err != nil || !slices.Contains(paths, root) || slices.Contains(paths, "stale") {
		t.Fatal(paths)
	}
	for _, path := range []string{filepath.Dir(root), filepath.Join(root, "child")} {
		if changed, err := b.RemoveProject(t.Context(), path); err != nil || changed {
			t.Fatal(path, err)
		}
	}
	if _, err := b.RemoveProject(t.Context(), "atlas"); err == nil {
		t.Fatal("accepted relative path")
	}
	if changed, err := b.RemoveProject(t.Context(), strings.ToUpper(filepath.ToSlash(root))+"/"); !changed || err != nil {
		t.Fatal(changed, err)
	}
	if changed, err := b.RemoveProject(t.Context(), root); changed || err != nil {
		t.Fatal(changed, err)
	}
	s, _, err := readProjectSettings(home, true)
	if err != nil {
		t.Fatal(err)
	}
	if string(s["project-order"]) != `["b"]` || string(s["project-appearances"]) != `{"b":"keep"}` ||
		!strings.Contains(string(s[localProjects]), "untouched") || string(s["projectless-thread-ids"]) != `["existing","t1"]` {
		t.Fatal(s)
	}
	var threads projectSettings
	if err = s.read("thread-project-assignments", &threads); err != nil || len(threads) != 2 || threads["t1"] != nil {
		t.Fatal(threads, err)
	}
	var raw string
	if err = db.QueryRow("SELECT value FROM settings WHERE key='unrelated'").Scan(&raw); err != nil || raw != `"keep"` {
		t.Fatal(raw, err)
	}
	if data, err := os.ReadFile(file); err != nil || !strings.Contains(string(data), "stale") {
		t.Fatal("touched legacy file")
	}
}

func TestRemoveProjectConflict(t *testing.T) {
	home := t.TempDir()
	root := filepath.Join(home, "Atlas")
	db := projectFixture(t, home, root, "")
	s, raw, err := readProjectSettings(home, true)
	if err != nil {
		t.Fatal(err)
	}
	updates, _, err := s.without(root)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`UPDATE settings SET value='["b","a"]' WHERE key='project-order'`); err != nil {
		t.Fatal(err)
	}
	if err = s.save(home, raw, updates); !errors.Is(err, projectChanged) {
		t.Fatal(err)
	}
	if paths, err := desktopProjectPaths(home); err != nil || len(paths) != 2 {
		t.Fatal("partial write", err, paths)
	}
	for _, v := range []object{
		{"a": object{"rootPaths": []string{root, "other"}}},
		{"a": object{"rootPaths": []string{root}}, "b": object{"rootPaths": []string{root}}},
		{"a": object{"rootPaths": []string{root}, "chatGptBacking": object{}}},
	} {
		s[localProjects], _ = json.Marshal(v)
		if _, _, err := s.without(root); err == nil {
			t.Fatal("ambiguous project")
		}
	}
}

func TestRemoveLegacyProject(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	root := filepath.Join(home, "Atlas")
	file := filepath.Join(home, ".codex-global-state.json")
	data, _ := json.Marshal(object{workspaceRoots: []string{root, root + "2"}, "unrelated": object{"n": 1234567890123456789}})
	if err := os.WriteFile(file, data, 0600); err != nil {
		t.Fatal(err)
	}
	if ok, err := new(Board).RemoveProject(t.Context(), root); !ok || err != nil {
		t.Fatal(ok, err)
	}
	got, _, err := readProjectSettings(home, true)
	if err != nil || string(got["unrelated"]) != `{"n":1234567890123456789}` {
		t.Fatal(got, err)
	}
	if roots, err := desktopProjectPaths(home); err != nil || !slices.Equal(roots, []string{root + "2"}) {
		t.Fatal(roots, err)
	}
}

func TestServerProjectIdentity(t *testing.T) {
	root := t.TempDir()
	for _, match := range []string{"expected", "different"} {
		deleted := false
		call := func(_ context.Context, method string, params any) (json.RawMessage, error) {
			p := params.(object)
			switch method {
			case "project/list":
				if p["cursor"] == nil {
					return json.RawMessage(`{"data":[],"nextCursor":"2"}`), nil
				}
				return json.Marshal(object{"data": []object{{"id": match, "roots": []object{{"path": root}}}}})
			case "project/delete":
				if p["projectId"] != "expected" {
					t.Fatal("wrong server id")
				}
				deleted = true
				return json.RawMessage("{}"), nil
			}
			t.Fatal(method)
			return nil, nil
		}
		err := deleteServerProject(t.Context(), call, root, "expected")
		if deleted != (match == "expected") || deleted != (err == nil) {
			t.Fatal(match, deleted, err)
		}
	}
}

// Use a disposable CODEX_HOME. Never run create/delete against the user's list.
func TestIsolatedCodexProjectRemoval(t *testing.T) {
	if os.Getenv("CODEPAW_TEST_PROJECTS") != "1" {
		t.Skip("requires Codex project API")
	}
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	root := filepath.Join(home, "atlas")
	if err := os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(root, "keep.txt")
	if err := os.WriteFile(file, []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	cmd, err := newCommand()
	if err != nil {
		t.Fatal(err)
	}
	cmd.Dir = home
	c, err := launchServer(cmd, nil, func(string) {}, true)
	if err != nil {
		t.Fatal(err)
	}
	defer c.stop()
	projectFixture(t, home, filepath.Join(home, "existing"), "existing-server-id")
	b := new(Board)
	for range 2 {
		if err = b.AddProject(t.Context(), root); err != nil {
			t.Fatal(err)
		}
	}
	page := request[struct{ Data []struct{ ID string } }](t, c, "project/list", object{})
	if len(page.Data) != 1 {
		t.Fatal("duplicate server projects", len(page.Data))
	}
	id := page.Data[0].ID
	s, _, err := readProjectSettings(home, true)
	if err != nil {
		t.Fatal(err)
	}
	_, ids, err := s.serverMapping(home)
	catalog, err := b.Projects()
	if err != nil || len(catalog) != 3 || catalog[2].Path != root || ids[catalog[2].ID] != id {
		t.Fatal("desktop and server mismatch", err)
	}
	thread := request[struct {
		Thread struct{ ID, ProjectID string }
	}](t, c, "thread/start", object{"cwd": root, "projectId": id}).Thread
	if thread.ProjectID != id {
		t.Fatal("thread assignment failed")
	}
	if changed, err := new(Board).RemoveProject(t.Context(), root); err != nil || !changed {
		t.Fatal(changed, err)
	}
	if paths, err := desktopProjectPaths(home); err != nil || slices.Contains(paths, root) {
		t.Fatal(paths, err)
	}
	if list := request[struct{ Data []object }](t, c, "project/list", object{}); len(list.Data) != 0 {
		t.Fatal("server project survived")
	}
	after := request[struct {
		Thread struct{ ID, ProjectID string }
	}](t, c, "thread/read", object{"threadId": thread.ID}).Thread
	if after.ID != thread.ID || after.ProjectID != "" {
		t.Fatal("thread not preserved or not detached", after)
	}
	if content, err := os.ReadFile(file); err != nil || string(content) != "keep" {
		t.Fatal("project file changed")
	}
	if err = b.AddProject(t.Context(), root); err != nil {
		t.Fatal("could not re-add", err)
	}
	if list := request[struct{ Data []object }](t, c, "project/list", object{}); len(list.Data) != 1 {
		t.Fatal("re-add not synced")
	}
}
