package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestProfileMigrationAndRecovery(t *testing.T) {
	dir := t.TempDir()
	b := testBoard(t, dir)
	// Reopen an actual previous-version database. The importer must leave
	// existing todos, queue preferences and other settings alone.
	mustOK(t, b.ImportTodos([]string{`{"id":"old","revision":"1","title":"已导入"}`}, 6))
	_, err := b.store.db.Exec("DROP TABLE session_recovery; PRAGMA user_version=6;")
	mustOK(t, err)
	b.closeStore()
	b = testBoard(t, dir)
	previous, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	entries := map[string]string{
		defaultsKey:                   `{"model":"custom","access":"read-only","restoreSessions":true}`,
		"codepaw.projectGroups.v1":    `{"groups":[{"id":"team","paths":[]}],"collapsed":["team"]}`,
		"codepaw.threadMarks.v1":      `{"pins":["t1"],"stars":["t2"]}`,
		"codepaw.recentResources":     `["r2","r1"]`,
		`codepaw.commands.v1:d:\work`: `[{"name":"run","command":"npm test","env":"SAMPLE=1"}]`,
	}
	recovery := `{"initial":{"text":"新会话","filesId":"intro"},"panes":[{"draft":{"text":"草稿","filesId":"draft"},"queue":[{"text":"待发1","filesId":"queued"},{"text":"待发2"}]}]}`
	files := map[string]string{
		"intro":  `[{"name":"引用","kind":"thread","threadId":"target"}]`,
		"draft":  `[{"name":"a.png","kind":"image","data":"data:image/png;base64,YQ=="}]`,
		"queued": `[{"name":"b.txt","kind":"text","data":"待发文件内容"}]`,
	}
	for _, name := range []string{"intro", "draft", "queued"} {
		id := "draft:" + bundleDigest(files[name])
		recovery = strings.Replace(recovery, `"filesId":"`+name+`"`, `"filesId":"`+id+`"`, 1)
		if b.ImportProfile(entries, recovery) == nil {
			t.Fatalf("accepted missing %s", id)
		}
		snap, err := b.WorkspaceChanges(0)
		mustOK(t, err)
		if snap.Version != previous.Version || snap.State["profileImported"] != "" || snap.State[defaultsKey] != "" {
			t.Fatal("partial profile after failed import")
		}
		for range 2 {
			stored, err := b.PutDraftFiles(files[name])
			mustOK(t, err)
			if stored != id {
				t.Fatal("different ID on retry", name)
			}
		}
	}
	mustOK(t, b.ImportProfile(entries, recovery))
	other := testBoard(t, dir)
	mustOK(t, other.ImportProfile(map[string]string{defaultsKey: "{}"}, ""))
	snap, err := other.WorkspaceChanges(0)
	mustOK(t, err)
	for k, v := range entries {
		if snap.State[k] != v {
			t.Errorf("missing setting %s", k)
		}
	}
	if snap.State["profileImported"] != "1" || snap.State["concurrency"] != "6" || len(snap.Records["todos"]) != 1 {
		t.Fatal("invalid migration")
	}
	raw, err := other.SessionRecovery()
	mustOK(t, err)
	if raw != recovery {
		t.Fatal("lost drafts or queue")
	}
	for id, want := range files {
		got, err := other.TodoFiles("draft:" + bundleDigest(want))
		mustOK(t, err)
		if got != want {
			t.Errorf("corrupt %s", id)
		}
	}
	paths, err := filepath.Glob(filepath.Join(dir, "attachments", "*.json"))
	mustOK(t, err)
	if len(paths) != len(files) {
		t.Fatal("missing attachment bundles")
	}
	next := strings.Replace(recovery, "草稿", "edited", 1)
	mustOK(t, b.SaveRecovery(next))
	unchanged, err := other.WorkspaceChanges(snap.Version)
	mustOK(t, err)
	if unchanged.State != nil || unchanged.Version != snap.Version {
		t.Fatal("typing refreshed shared workspace")
	}
	for _, bad := range []string{"{}", `{"initial":{"text":"x","files":[{"data":"inline"}]},"panes":[]}`, strings.Replace(next, "draft:", "missing:", 1)} {
		if b.SaveRecovery(bad) == nil {
			t.Fatal("invalid snapshot replaced good data")
		}
	}
	got, err := other.SessionRecovery()
	mustOK(t, err)
	if got != next {
		t.Fatal("lost last good snapshot")
	}
	backup, err := b.store.backup(time.UTC)
	mustOK(t, err)
	contents, err := os.ReadFile(backup)
	mustOK(t, err)
	if strings.Contains(string(contents), "data:image/") || strings.Contains(string(contents), "待发文件内容") {
		t.Fatal("inline attachment in DB")
	}
}

func TestProfileConflictAndDisableRecovery(t *testing.T) {
	dir := t.TempDir()
	b := testBoard(t, dir)
	other := testBoard(t, dir)
	const raw = `{"initial":{"text":"draft"},"panes":[]}`
	mustOK(t, b.ImportProfile(nil, raw))
	for _, key := range []string{"version", "codepawSkill", "profileImported", "timeZone", "codepaw.theme", "codepaw.sidebarWidth", "codepaw.terminalHeight", "codepaw.workspace.v1"} {
		if b.SaveProfile(key, "{}", "") == nil {
			t.Fatal("accepted", key)
		}
	}
	for _, invalid := range []string{"", "{", "null", "[]"} {
		if b.SaveProfile(defaultsKey, invalid, "") == nil {
			t.Fatal("invalid setting accepted")
		}
	}
	mustOK(t, b.SaveProfile(defaultsKey, "{}", ""))
	if !errors.Is(other.SaveProfile(defaultsKey, "{}", ""), errConflict) {
		t.Fatal("overwrote existing entry")
	}
	mustOK(t, other.SaveProfile(defaultsKey, `{"restoreSessions":false}`, "{}"))
	if !errors.Is(b.SaveProfile(defaultsKey, "{}", "{}"), errConflict) {
		t.Fatal("stale write")
	}
	mustOK(t, b.SaveRecovery(raw))
	got, err := b.SessionRecovery()
	mustOK(t, err)
	if got != "" {
		t.Fatal("disabled recovery was resurrected")
	}
	mustOK(t, b.SaveProfile(defaultsKey, "{}", `{"restoreSessions":false}`))
	mustOK(t, other.SaveRecovery(raw))
	got, err = b.SessionRecovery()
	mustOK(t, err)
	if got != raw {
		t.Fatal("failed to re-enable recovery")
	}
}
