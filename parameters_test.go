package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestParameterNestedRunAndRetry(t *testing.T) {
	b := testBoard(t, t.TempDir())
	day := parameter{Name: "日期", Kind: "date", Required: true, Preset: "yesterday"}
	mustOK(t, b.SaveResource(resource{ID: "leaf", Name: "底层", Params: []parameter{day}, Text: "{{日期}}，{{ 日期 }}", Fields: []resourceField{{Name: "日期", Value: "{{日期}}"}}}))
	mustOK(t, b.SaveResource(resource{ID: "mid", Name: "中间层", Refs: []string{"leaf"}, Text: "{{日期}}"}))
	mustOK(t, b.SaveResource(resource{ID: "select", Name: "可选", Text: "{{日期}} · {{主题}}", Params: []parameter{{Name: "主题", Kind: "text", Required: true}}}))
	task := testTask(t, b)
	task.Refs = []string{"mid"}
	day.Preset = "today"
	task.Params = []parameter{day, {Name: "资料", Kind: "resource", Value: "select"}}
	task.Plan = schedule{Kind: "daily", Time: "08:00"}
	const text = "核对 {{日期}} 和 {{资料}}"
	if err := b.SaveTask(task, text, ""); err == nil || !strings.Contains(err.Error(), "主题") {
		t.Fatal("missing nested default", err)
	}
	task.Plan = schedule{}
	mustOK(t, b.SaveTask(task, text, ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	if _, err = b.QueueTask(task.ID, ""); err == nil {
		t.Fatal("missing required value")
	}
	if _, err = b.QueueTaskWithParams(task.ID, "other", paramValues{"主题": "v"}); err == nil {
		t.Fatal("stale revision")
	}
	values := paramValues{"日期": "2024-02-29", "主题": "{{日期}}", "资料": "select"}
	id, err := b.QueueTaskWithParams(task.ID, task.Revision, values)
	mustOK(t, err)
	c, err := b.ClaimTask(t.Context(), id, task.Revision)
	mustOK(t, err)
	if c.Text != "核对 2024-02-29 和 可选" || len(c.Resources) != 3 || c.Resources[0].Text != "2024-02-29" || c.Resources[1].Text != "2024-02-29，2024-02-29" || c.Resources[1].Fields[0].Value != "2024-02-29" || c.Resources[2].Text != "2024-02-29 · {{日期}}" {
		t.Fatal(c)
	}
	raw, err := b.TaskPreview(id, "")
	mustOK(t, err)
	var snapshot struct {
		Text, Template string
		Values, Labels paramValues
	}
	mustOK(t, json.Unmarshal([]byte(raw), &snapshot))
	if snapshot.Text != c.Text || snapshot.Template != text || snapshot.Labels["资料"] != "可选" || snapshot.Values["资料"] != "select" {
		t.Fatal(snapshot)
	}
	doc, err := b.TaskDocument(task.ID)
	mustOK(t, err)
	if doc.Text != text || latestResource(t, b, "mid").Text != "{{日期}}" {
		t.Fatal("mutated templates")
	}
	_, err = b.RecordTask(id, runProgress{Status: "failed", ThreadID: "finished"})
	mustOK(t, err)
	retry, err := b.QueueTask(task.ID, id)
	mustOK(t, err)
	r, err := getRun(b.store.db, retry)
	mustOK(t, err)
	if r.Values["日期"] != "2024-02-29" || r.Values["主题"] != "{{日期}}" || r.Retry != id {
		t.Fatal(r)
	}
}

func TestParameterScheduledBinding(t *testing.T) {
	b := testBoard(t, t.TempDir())
	mustOK(t, b.SetTimeZone("Asia/Shanghai", ""))
	task := testTask(t, b)
	task.Plan = schedule{Kind: "once", Date: "2099-01-01", Time: "00:03"}
	task.Params = []parameter{{Name: "日期", Kind: "date", Preset: "today"}, {Name: "范围", Kind: "range", Preset: "lastMonth"}}
	mustOK(t, b.SaveTask(task, "{{范围}}，{{日期}}", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	mustOK(t, b.store.tick(task.Next+86400000, true))
	snap, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	var run taskRun
	mustOK(t, json.Unmarshal(snap.Records["runs"][0], &run))
	if run.Status != "skipped" || run.Values["日期"] != "2099-01-01" || run.Values["范围"] != "2098-12-01 至 2098-12-31" {
		t.Fatal(run)
	}
}

func TestParameterValidation(t *testing.T) {
	min := 1.0
	for _, p := range []parameter{
		{Name: "无效", Kind: "date", Value: "2025-02-29"},
		{Name: "无效", Kind: "range", Value: "2026-12-12 至 2026-12-11"},
		{Name: "无效", Kind: "multi", Options: []string{"x"}, Value: "[\"y\"]"},
		{Name: "无效", Kind: "single", Options: []string{"x", "x"}},
		{Name: "无效", Kind: "number", Value: "0", Min: &min},
	} {
		if checkParameters([]parameter{p}) == nil {
			t.Fatal(p)
		}
	}
	b := testBoard(t, t.TempDir())
	mustOK(t, b.SaveResource(resource{ID: "a", Name: "A", Params: []parameter{{Name: "目标", Kind: "resource"}}}))
	mustOK(t, b.SaveResource(resource{ID: "b", Name: "B", Refs: []string{"a"}}))
	if _, err := bindParameters(b.store.db, taskDefinition{Refs: []string{"a"}}, paramValues{"目标": "b"}, time.Now(), true); err == nil {
		t.Fatal("dynamic cycle")
	}
	if err := b.SaveResource(resource{ID: "c", Name: "C", Refs: []string{"a"}, Params: []parameter{{Name: "目标", Kind: "text"}}}); err == nil {
		t.Fatal("conflicting types")
	}
}

func TestTaskHistoryScope(t *testing.T) {
	b := testBoard(t, t.TempDir())
	task := testTask(t, b)
	task.Paths = []string{"D:\\repo"}
	task.History = "7d"
	mustOK(t, b.SaveTask(task, "read", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	if task.History != "projects" {
		t.Fatal("legacy scope")
	}
	id, err := b.QueueTask(task.ID, "")
	mustOK(t, err)
	if _, err := b.taskHistoryFor(id); err == nil {
		t.Fatal("queued task has access")
	}
	_, err = b.ClaimTask(t.Context(), id, task.Revision)
	mustOK(t, err)
	_, err = b.RecordTask(id, runProgress{Status: "done", ThreadID: "own"})
	mustOK(t, err)
	id, err = b.QueueTask(task.ID, "")
	mustOK(t, err)
	_, err = b.ClaimTask(t.Context(), id, task.Revision)
	mustOK(t, err)
	h, err := b.taskHistoryFor(id)
	mustOK(t, err)
	raw, err := json.Marshal(object{"nextCursor": "p2", "data": []object{
		{"id": "own", "cwd": "D:\\repo"}, {"id": "outside", "cwd": "D:\\repo-other"}, {"id": "old", "cwd": "d:/repo", "updatedAt": 1, "preview": "sensitive"},
	}})
	mustOK(t, err)
	out, err := h.page(raw)
	mustOK(t, err)
	if len(h.listed) != 1 || !h.listed["old"] || strings.Contains(out, "sensitive") || !strings.Contains(out, "p2") {
		t.Fatal(out)
	}
	if _, err := (*client)(nil).readTaskHistory(context.Background(), h, referenceArgs{ThreadID: "outside"}); err == nil {
		t.Fatal("unlisted thread")
	}
}
