package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func testTask(t *testing.T, b *Board) taskDefinition {
	t.Helper()
	return taskDefinition{ID: "task", Name: "周报", Access: "workspace", Notify: "all", Session: "new", Structured: true, Refs: []string{}, Paths: []string{}}
}
func TestTaskOutputFormats(t *testing.T) {
	b := testBoard(t, t.TempDir())
	mustOK(t, b.SetTimeZone("UTC", ""))
	task := testTask(t, b)
	task.Structured = false
	task.History = "12d"
	mustOK(t, b.SaveTask(task, "整理文件", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	doc, err := b.TaskDocument(task.ID)
	mustOK(t, err)
	for _, structured := range []bool{false, true} {
		task.Structured = structured
		mustOK(t, b.SaveTask(task, doc.Text, doc.Hash))
		task, err = getTask(b.store.db, task.ID)
		mustOK(t, err)
		id, err := b.QueueTask(task.ID, "")
		mustOK(t, err)
		c, err := b.ClaimTask(t.Context(), id, task.Revision)
		mustOK(t, err)
		if c.Run.Until != 0 || c.Run.From != 0 || task.History != "all" {
			t.Fatalf("legacy grant still time limited: %+v", c.Run)
		}
		file := filepath.Join(task.Workspace, c.Run.Output, "result.json")
		raw := `{"summary":"已整理","fields":{"目录":"素材","已发布":false,"新增":0,"作者":null}}`
		mustOK(t, os.WriteFile(file, []byte(raw), 0600))
		run, err := b.RecordTask(id, runProgress{Status: "done", Summary: "执行完成"})
		mustOK(t, err)
		if run.Error != "" || len(run.Files) != 1 {
			t.Fatal(run)
		}
		if structured {
			if run.Level != "" || run.Summary != "已整理" || !strings.Contains(string(run.Result), `"已发布":false`) {
				t.Fatal(run)
			}
		} else if len(run.Result) > 0 || run.Summary != "执行完成" {
			t.Fatal("interpreted ordinary user file as metadata")
		}
	}
}

func TestTaskCalendar(t *testing.T) {
	loc, err := time.LoadLocation("Asia/Shanghai")
	mustOK(t, err)
	p := schedule{Kind: "weekly", Days: []int{5}, Time: "18:00"}
	start := time.Date(2026, 12, 24, 4, 30, 0, 0, time.UTC)
	n, e := p.next(start.UnixMilli(), loc)
	mustOK(t, e)
	if time.UnixMilli(n).UTC() != time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC) {
		t.Fatal(n)
	}
	p.Kind = "weekdays"
	m, e := p.next(n, loc)
	mustOK(t, e)
	if m-n != 3*86400000 {
		t.Fatal(m)
	}
	loc, err = time.LoadLocation("America/New_York")
	mustOK(t, err)
	p.Kind = "daily"
	p.Time = "02:30"
	n, e = p.next(time.Date(2026, 3, 7, 22, 0, 0, 0, time.UTC).UnixMilli(), loc)
	mustOK(t, e)
	if time.UnixMilli(n).UTC().Day() != 9 {
		t.Fatal(n)
	}
	p.Kind = "once"
	p.Date = "2026-03-08"
	if _, e = p.next(start.UnixMilli(), loc); e == nil {
		t.Fatal("nonexistent local hour accepted")
	}
}
func TestTaskScheduledOnce(t *testing.T) {
	dir := t.TempDir()
	b := testBoard(t, dir)
	other := testBoard(t, dir)
	mustOK(t, b.SetTimeZone("Asia/Shanghai", ""))
	task := testTask(t, b)
	task.History = "yesterday"
	task.Plan = schedule{Kind: "once", Date: time.Now().UTC().AddDate(0, 0, 2).Format("2006-01-02"), Time: "09:00"}
	mustOK(t, b.SaveTask(task, "检查昨天的日志", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	at := task.Next
	var wg sync.WaitGroup
	for _, board := range []*Board{b, other} {
		wg.Go(func() {
			if err := board.store.tick(at+5000, true); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	snap, err := other.WorkspaceChanges(0)
	mustOK(t, err)
	if len(snap.Records["runs"]) != 1 {
		t.Fatal("expected exactly one scheduled run")
	}
	var r taskRun
	mustOK(t, json.Unmarshal(snap.Records["runs"][0], &r))
	if r.Source != "scheduled" || r.Status != "queued" || r.Planned != at {
		t.Fatal(r)
	}
	task, err = getTask(other.store.db, task.ID)
	mustOK(t, err)
	if task.Next != 0 || task.Plan.Kind != "" {
		t.Fatal("single schedule still active")
	}
	c, err := other.ClaimTask(t.Context(), r.ID, task.Revision)
	mustOK(t, err)
	if c.Run.Until != 0 || c.Run.From != 0 {
		t.Fatal("scheduled history is time limited", c.Run)
	}
	result := filepath.Join(task.Workspace, c.Run.Output, "result.json")
	mustOK(t, os.WriteFile(result, []byte(`{"level":"normal","summary":"没有异常","metrics":{"count":null}}`), 0600))
	done, err := b.RecordTask(r.ID, runProgress{Status: "done"})
	mustOK(t, err)
	if done.Level != "unknown" || done.Error == "" || done.Result != nil {
		t.Fatal("unavailable measurement treated as zero", done)
	}
}

func TestTaskLifecycle(t *testing.T) {
	dir := t.TempDir()
	b := testBoard(t, dir)
	d := testTask(t, b)
	d.History = "week"
	d.Plan = schedule{Kind: "interval", Minutes: 10}
	mustOK(t, b.SaveTask(d, "写周报", ""))
	current := func() taskDefinition { q, e := getTask(b.store.db, d.ID); mustOK(t, e); return q }
	d = current()
	wantWorkspace, err := filepath.EvalSymlinks(filepath.Join(dir, "Tasks", d.Name))
	mustOK(t, err)
	if d.Workspace != wantWorkspace || d.Next == 0 {
		t.Fatal(d)
	}
	check, err := b.TaskDocument(d.ID)
	mustOK(t, err)
	if check.Hash != d.Hash || check.Text != "写周报" {
		t.Fatal(check)
	}
	mustOK(t, b.SaveTask(d, "新周报", d.Hash))
	d = current()
	id, err := b.QueueTask(d.ID, "")
	mustOK(t, err)
	if d.Next != current().Next {
		t.Fatal("manual run moved scheduled time")
	}
	if _, e := b.QueueTask(d.ID, ""); e == nil {
		t.Fatal("duplicate run")
	}
	c, err := b.ClaimTask(t.Context(), id, d.Revision)
	mustOK(t, err)
	if c.Run.From != 0 || c.Text != "新周报" {
		t.Fatal(c)
	}
	if _, e := b.ClaimTask(t.Context(), id, d.Revision); e == nil {
		t.Fatal("duplicate claim")
	}
	_, err = b.RecordTask(id, runProgress{Status: "waiting", ThreadID: "thread"})
	mustOK(t, err)
	b2 := testBoard(t, dir)
	var wg sync.WaitGroup
	for _, x := range []*Board{b, b2} {
		wg.Go(func() {
			if e := x.store.tick(d.Next, true); e != nil {
				t.Error(e)
			}
		})
	}
	wg.Wait()
	snap, e := b.WorkspaceChanges(0)
	mustOK(t, e)
	if len(snap.Records["runs"]) != 2 || !strings.Contains(string(snap.Records["runs"][0]), "skipped") {
		t.Fatal("trigger did not skip exactly once")
	}
	out := filepath.Join(d.Workspace, c.Run.Output)
	mustOK(t, os.WriteFile(filepath.Join(out, "report.md"), []byte("ok"), 0600))
	mustOK(t, os.WriteFile(filepath.Join(out, "result.json"), []byte(`{"level":"warning","summary":"2 项异常","metrics":{"count":2},"artifacts":["report.md"]}`), 0600))
	final, err := b.RecordTask(id, runProgress{Status: "done", Tokens: 22})
	mustOK(t, err)
	if final.ThreadID != "thread" || final.Level != "warning" || final.Error != "" || len(final.Files) != 2 || !json.Valid(final.Result) {
		t.Fatal(final)
	}
	text, err := b.TaskPreview(id, "report.md")
	mustOK(t, err)
	if text != "ok" {
		t.Fatal(text)
	}
	if _, e = b.TaskPreview(id, "../../../TASK.md"); e == nil {
		t.Fatal("escaped output")
	}
	d = current()
	mustOK(t, b.store.tick(d.Next+15*60000, true))
	snap, e = b.WorkspaceChanges(0)
	mustOK(t, e)
	var missed taskRun
	mustOK(t, json.Unmarshal(snap.Records["runs"][0], &missed))
	if missed.Missed != 2 || missed.Status != "skipped" {
		t.Fatal(missed)
	}
	mustOK(t, b.ManageTask(d.ID, current().Revision, "pause"))
	if current().Next != 0 {
		t.Fatal("pause")
	}
	retry, err := b.QueueTask(d.ID, id)
	mustOK(t, err)
	c2, err := b.ClaimTask(t.Context(), retry, current().Revision)
	mustOK(t, err)
	if c2.Run.From != c.Run.From || c2.Run.Output == c.Run.Output {
		t.Fatal("invalid retry")
	}
	final, err = b.RecordTask(retry, runProgress{Status: "done"})
	mustOK(t, err)
	if final.Level != "unknown" || final.Error == "" {
		t.Fatal("missing result shown as normal")
	}
	mustOK(t, b.ManageTask(d.ID, current().Revision, "resume"))
	mustOK(t, b.ManageTask(d.ID, current().Revision, "cancel"))
	mustOK(t, b.ManageTask(d.ID, current().Revision, "delete"))
	if _, err = os.Stat(out); err != nil {
		t.Fatal("deleted reports")
	}
}
func TestReviewedTaskQueue(t *testing.T) {
	b := testBoard(t, t.TempDir())
	task := testTask(t, b)
	mustOK(t, b.SaveTask(task, "参数 {{范围}}", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	id, err := b.QueueReviewedTask(task.ID, task.Revision)
	mustOK(t, err)
	if b.CancelQueuedTask(task.ID, "stale", id) == nil || b.CancelQueuedTask("other", task.Revision, id) == nil {
		t.Fatal("accepted stale cancellation")
	}
	mustOK(t, b.CancelQueuedTask(task.ID, task.Revision, id))
	if _, err := b.QueueReviewedRetry(task.ID, "stale", id); err == nil {
		t.Fatal("accepted stale retry")
	}
	retry, err := b.QueueReviewedRetry(task.ID, task.Revision, id)
	mustOK(t, err)
	c, err := b.ClaimTask(t.Context(), retry, task.Revision)
	mustOK(t, err)
	if c.Run.Retry != id || b.CancelQueuedTask(task.ID, task.Revision, retry) == nil {
		t.Fatal("cancelled a running worker")
	}
	_, err = b.RecordTask(retry, runProgress{Status: "running", ReadOnlyFallback: true})
	mustOK(t, err)
	_, err = b.RecordTask(retry, runProgress{Status: "done"})
	mustOK(t, err)
	record, err := getRun(b.store.db, retry)
	mustOK(t, err)
	saved, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	if !record.ReadOnlyFallback || saved.Access != task.Access || saved.Revision != task.Revision {
		t.Fatal("read-only fallback should only affect this run")
	}
	if _, err = b.QueueReviewedRetry(task.ID, task.Revision, retry); err == nil {
		t.Fatal("retried a successful run")
	}
}

func TestTaskMemory(t *testing.T) {
	b := testBoard(t, t.TempDir())
	d := testTask(t, b)
	mustOK(t, b.SaveTask(d, "写周报", ""))
	d, err := getTask(b.store.db, d.ID)
	mustOK(t, err)
	empty, err := b.TaskMemory(d.ID)
	mustOK(t, err)
	mustOK(t, b.SaveTaskMemory(d.ID, d.Revision, empty.Hash, "上次截止日期"))
	if b.SaveTaskMemory(d.ID, d.Revision, empty.Hash, "覆盖") == nil {
		t.Fatal("overwrote a newer note")
	}
	note, err := b.TaskMemory(d.ID)
	mustOK(t, err)
	if note.Text != "上次截止日期" {
		t.Fatal(note)
	}
	mustOK(t, b.SaveTaskMemory(d.ID, d.Revision, note.Hash, ""))
	_, err = b.QueueTask(d.ID, "")
	mustOK(t, err)
	if b.SaveTaskMemory(d.ID, d.Revision, digest(nil), "运行中") == nil {
		t.Fatal("edited memory of a queued task")
	}
}

func TestTaskInputsChanged(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := resource{ID: "r", Name: "写作规范", Fields: []resourceField{{Name: "语言", Value: "中文"}}}
	mustOK(t, b.SaveResource(r))
	d := testTask(t, b)
	d.Plan = schedule{Kind: "daily", Time: "13:00"}
	d.Refs = []string{"r"}
	mustOK(t, b.SaveTask(d, "run", ""))
	d, err := getTask(b.store.db, d.ID)
	mustOK(t, err)
	r = latestResource(t, b, "r")
	if b.DeleteResource(r.ID, r.Revision) == nil {
		t.Fatal("deleted required resource")
	}
	r.Fields[0].Value = "英文"
	mustOK(t, b.SaveResource(r))
	id, err := b.QueueTask(d.ID, "")
	mustOK(t, err)
	if _, e := b.ClaimTask(t.Context(), id, d.Revision); e == nil {
		t.Fatal("changed field was not checked")
	}
	d, err = getTask(b.store.db, d.ID)
	mustOK(t, err)
	if !d.Plan.Paused {
		t.Fatal("unconfirmed task inputs")
	}
	mustOK(t, os.WriteFile(filepath.Join(d.Workspace, "TASK.md"), []byte("outside"), 0600))
	if b.SaveTask(d, "replace", d.Hash) == nil {
		t.Fatal("external edit overwritten")
	}
}
