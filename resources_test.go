package main

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

func latestResource(t *testing.T, b *Board, id string) resource {
	t.Helper()
	snap, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	for _, raw := range snap.Records["resources"] {
		var r resource
		mustOK(t, json.Unmarshal(raw, &r))
		if r.ID == id {
			return r
		}
	}
	t.Fatal(id)
	return resource{}
}
func TestResourceGraph(t *testing.T) {
	b := testBoard(t, t.TempDir())
	folder := resource{ID: "folder", Name: "服务", Kind: "分组"}
	mustOK(t, b.SaveResource(folder))
	mustOK(t, b.SaveResource(resource{ID: "child", Name: "子分组", Parent: "folder", Kind: "分组"}))
	folder = latestResource(t, b, "folder")
	folder.Parent = "child"
	if b.SaveResource(folder) == nil {
		t.Fatal("group cycle")
	}
	mustOK(t, b.SaveResource(resource{ID: "a", Parent: "child", Name: "规范", Kind: "文本资料"}))
	r := resource{ID: "b", Name: "助手", Kind: "提示词", Refs: []string{"a"}}
	mustOK(t, b.SaveResource(r))
	a := latestResource(t, b, "a")
	a.Refs = []string{"b"}
	if b.SaveResource(a) == nil || b.DeleteResource(a.ID, a.Revision) == nil {
		t.Fatal("accepted invalid reference")
	}
	a.Refs = nil
	a.Name = "改名"
	mustOK(t, b.SaveResource(a))
	if b.SaveResource(a) == nil {
		t.Fatal("accepted stale resource")
	}
}

func TestResourcePreservesCredentialExamples(t *testing.T) {
	b := testBoard(t, t.TempDir())
	item := resource{
		ID: "sample", Name: "配置示例", Text: "密码：example-only\n{{token}}",
		Fields: []resourceField{{Name: "password", Value: "example-field"}},
		Params: []parameter{{Name: "token", Kind: "text", Value: "example-default"}},
	}
	mustOK(t, b.SaveResource(item))
	saved := latestResource(t, b, item.ID)
	if saved.Text != item.Text || len(saved.Fields) != 1 || saved.Fields[0] != item.Fields[0] ||
		len(saved.Params) != 1 || saved.Params[0].Value != item.Params[0].Value {
		t.Fatal("resource data changed during storage")
	}
}

func TestResourceUsedByTodo(t *testing.T) {
	b := testBoard(t, t.TempDir())
	mustOK(t, b.SaveResource(resource{ID: "r", Name: "周报", Kind: "提示词"}))
	r := latestResource(t, b, "r")
	card := `{"id":"todo","revision":"1","title":"整理周报","resourceIds":["r"]}`
	mustOK(t, b.SaveTodo(card, "", true))
	if b.DeleteResource(r.ID, r.Revision) == nil {
		t.Fatal("deleted a referenced resource")
	}
	mustOK(t, b.DeleteTodo("todo", "1"))
	mustOK(t, b.DeleteResource(r.ID, r.Revision))
	if b.SaveTodo(card, "", true) == nil {
		t.Fatal("stale reference accepted")
	}
}

func TestResourceSourcesUpgrade(t *testing.T) {
	dir := t.TempDir()
	b := testBoard(t, dir)
	mustOK(t, b.SetTimeZone("UTC", ""))
	mustOK(t, b.SaveResource(resource{ID: "plain", Name: "规范"}))
	mustOK(t, b.SaveResource(resource{ID: "legacy", Name: "素材", Fields: []resourceField{{"地址", "原有内容"}}}))
	mustOK(t, b.SaveResource(resource{ID: "empty", Name: "无字段"}))
	mustOK(t, b.SaveResource(resource{ID: "duplicate", Name: "已有地址", Fields: []resourceField{{"网址", "https://example.test/items"}}}))
	mustOK(t, b.SaveResource(resource{ID: "nested", Name: "资料", Refs: []string{"legacy"}}))
	for _, id := range []string{"manual", "scheduled", "unaffected"} {
		task := testTask(t, b)
		task.ID, task.Name, task.Refs = id, id, []string{"nested"}
		if id != "manual" {
			task.Plan = schedule{Kind: "daily", Time: "08:00"}
		}
		if id == "unaffected" {
			task.Refs = []string{"plain"}
		}
		mustOK(t, b.SaveTask(task, "整理素材", ""))
	}
	before, err := getTask(b.store.db, "unaffected")
	mustOK(t, err)
	queued, err := b.QueueTask("manual", "")
	mustOK(t, err)
	// Simulate an installation with v5 resource bindings and an already queued run.
	_, err = b.store.db.Exec(`
		CREATE TABLE credentials(id TEXT PRIMARY KEY, endpoint TEXT NOT NULL, protected BLOB NOT NULL);
		INSERT INTO credentials VALUES('binding-id','https://example.test/items',X'1234');
		UPDATE resources SET body=json_set(body,'$.endpoint','','$.credential','');
		UPDATE resources SET body=json_set(body,'$.endpoint','https://example.test/items','$.credential','binding-id') WHERE id='legacy';
		UPDATE resources SET body=json_set(body,'$.endpoint','https://example.test/items','$.fields',null) WHERE id='empty';
		UPDATE resources SET body=json_set(body,'$.endpoint','https://example.test/items') WHERE id='duplicate';
		UPDATE tasks SET body=json_set(body,'$.fetch',json(CASE WHEN id='unaffected' THEN 'false' ELSE 'true' END));
		PRAGMA user_version=5;`)
	mustOK(t, err)
	b.closeStore()
	b = testBoard(t, dir)
	backups, err := filepath.Glob(filepath.Join(dir, "backups", "*.db"))
	mustOK(t, err)
	if len(backups) != 1 {
		t.Fatal("missing pre-upgrade backup")
	}
	snap, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	raw, err := json.Marshal(snap.Records)
	mustOK(t, err)
	for _, key := range []string{`"endpoint"`, `"credential"`, `"fetch"`, "binding-id"} {
		if strings.Contains(string(raw), key) {
			t.Fatal("legacy field leaked", key)
		}
	}
	var tables int
	mustOK(t, b.store.db.QueryRow("SELECT count(*) FROM sqlite_master WHERE name='credentials'").Scan(&tables))
	if tables != 0 {
		t.Fatal("obsolete bindings still in live database")
	}
	fields := latestResource(t, b, "legacy").Fields
	if len(fields) != 2 || fields[0].Value != "原有内容" || fields[1] != (resourceField{"原地址", "https://example.test/items"}) {
		t.Fatal(fields)
	}
	if empty := latestResource(t, b, "empty").Fields; len(empty) != 1 || empty[0] != (resourceField{"地址", fields[1].Value}) {
		t.Fatal("failed to retain URL on a resource without fields", empty)
	}
	if dup := latestResource(t, b, "duplicate").Fields; len(dup) != 1 || dup[0].Name != "网址" {
		t.Fatal("duplicate URL field", dup)
	}
	db := b.store.db
	plain, err := getTask(db, "unaffected")
	mustOK(t, err)
	if plain.Next != before.Next || plain.Plan.Paused || plain.Approval != before.Approval {
		t.Fatal("unrelated task changed")
	}
	run, err := b.QueueTask(plain.ID, "")
	mustOK(t, err)
	_, err = b.ClaimTask(t.Context(), run, plain.Revision)
	mustOK(t, err)
	manual, err := getTask(db, "manual")
	mustOK(t, err)
	if manual.Plan.Paused || manual.Plan.Kind != "" {
		t.Fatal("manual task acquired a schedule")
	}
	if _, err = b.ClaimTask(t.Context(), queued, manual.Revision); !errors.Is(err, errReviewTask) {
		t.Fatal("queued task dispatched without its inputs", err)
	}
	scheduled, err := getTask(db, "scheduled")
	mustOK(t, err)
	if !scheduled.Plan.Paused || scheduled.Next != 0 {
		t.Fatal("did not pause scheduled task")
	}
	if !errors.Is(b.ManageTask(scheduled.ID, scheduled.Revision, "resume"), errReviewTask) {
		t.Fatal("resume without review")
	}
	if _, err = b.QueueTask(scheduled.ID, ""); !errors.Is(err, errReviewTask) {
		t.Fatal("manual run without review", err)
	}
	mustOK(t, b.SaveTask(scheduled, "改用本地资料", scheduled.Hash))
	scheduled, err = getTask(db, "scheduled")
	mustOK(t, err)
	mustOK(t, b.ManageTask(scheduled.ID, scheduled.Revision, "resume"))
	scheduled, err = getTask(db, "scheduled")
	mustOK(t, err)
	run, err = b.QueueTask(scheduled.ID, "")
	mustOK(t, err)
	claim, err := b.ClaimTask(t.Context(), run, scheduled.Revision)
	mustOK(t, err)
	if len(claim.Resources) != 2 || claim.Resources[1].Fields[1] != fields[1] {
		t.Fatal("lost nested custom fields")
	}
}
