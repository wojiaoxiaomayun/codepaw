package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestProjectCatalog(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	root := filepath.Join(home, "Atlas")
	db := projectFixture(t, home, root, "")
	set := func(scope, key string, v any) {
		t.Helper()
		raw, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec("INSERT OR REPLACE INTO settings VALUES(?,?,?)", scope, key, string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	b := new(Board)
	set("global", "project-order", []string{"b", "a", "a", "removed"})
	set("global", workspaceRoots, []string{strings.ToUpper(root), filepath.Join(home, "stale")})
	set("global", "electron-renderer-content-owner", "owner")
	set("global", projectMigration+"owner", object{"local:" + home: object{"projectsMigrated": true}})
	state, _, err := readProjectSettings(home, true)
	if err != nil {
		t.Fatal(err)
	}
	_, ids, err := state.serverMapping(home)
	if err != nil || ids == nil || len(ids) != 0 {
		t.Fatal("missing initial app-server mapping", err)
	}
	const scope = "electron-owner-atoms:owner"
	set(scope, "electron:last-switched-workspace", object{"accountId": "active"})
	set(scope, "chatgpt-sidebar-state-v2", object{
		"active": object{"projects": []object{
			{"id": "g-p-one", "name": "Cloud"},
			{"id": "g-p-one", "name": "duplicate"},
			{"id": "../../bad", "name": "bad"},
		}},
		"inactive": object{"projects": []object{{"id": "g-p-two", "name": "inactive"}}},
	})
	set("electron-owner-atoms:other", "chatgpt-sidebar-state-v2", object{
		"active": object{"projects": []object{{"id": "g-p-other", "name": "wrong owner"}}},
	})
	list, err := b.Projects()
	if err != nil || len(list) != 3 || list[0].ID != "b" || list[1].ID != "a" || !list[2].Cloud || list[2].Path != "" || list[2].Name != "Cloud" {
		t.Fatal(list, err)
	}
	set(scope, "unified-sidebar-project-order-v1", []string{"codex:project:a", "chatgpt:project:g-p-one", "codex:project:b"})
	list, err = b.Projects()
	if err != nil || len(list) != 3 || list[0].ID != "a" || list[1].ID != "g-p-one" || list[2].ID != "b" {
		t.Fatal(list, err)
	}
	set(scope, "electron:last-switched-workspace", object{"accountId": "missing"})
	list, err = b.Projects()
	if err != nil || len(list) != 2 || list[0].ID != "a" || list[1].ID != "b" {
		t.Fatal(list, err)
	}
}

func TestAddProjectStorage(t *testing.T) {
	for _, mode := range []string{"fresh", "legacy", "desktop"} {
		t.Run(mode, func(t *testing.T) {
			home := t.TempDir()
			t.Setenv("CODEX_HOME", home)
			root := filepath.Join(home, "work", "项目甲")
			if err := os.MkdirAll(root, 0700); err != nil {
				t.Fatal(err)
			}
			switch mode {
			case "legacy":
				err := os.WriteFile(filepath.Join(home, ".codex-global-state.json"), []byte(`{"electron-saved-workspace-roots":[],"other":10}`), 0600)
				if err != nil {
					t.Fatal(err)
				}
			case "desktop":
				projectFixture(t, home, filepath.Join(home, "existing"), "")
			}
			b := new(Board)
			before, err := b.Projects()
			if err != nil {
				t.Fatal(err)
			}
			for range 2 {
				if err := b.AddProject(t.Context(), root); err != nil {
					t.Fatal(err)
				}
			}
			got, err := b.Projects()
			if err != nil || len(got) != len(before)+1 || got[len(before)].Path != root {
				t.Fatal(got, err)
			}
			if err := b.AddProject(t.Context(), filepath.Join(root, "missing")); err == nil {
				t.Fatal("accepted a missing directory")
			}
			if ok, err := b.RemoveProject(t.Context(), root); err != nil || !ok {
				t.Fatal(ok, err)
			}
			after, err := b.Projects()
			if err != nil || !slices.Equal(before, after) {
				t.Fatal("changed unrelated projects", after, err)
			}
		})
	}
}
