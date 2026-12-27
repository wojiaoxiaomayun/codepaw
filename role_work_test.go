package main

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestRoleTaskClaimAndSnapshot(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	mustOK(t, b.SaveResource(resource{ID: "demand", Name: "文档", Text: "按需资料正文 {{需求}}", Params: []parameter{{Name: "需求", Kind: "text", Required: true}}}))
	r.Groups[1].Members = []string{"demand"}
	var err error
	r.Revision, err = b.SaveRole(r)
	mustOK(t, err)
	task := testTask(t, b)
	task.RoleID = r.ID
	task.Refs = []string{"a"}
	task.Plan = schedule{Kind: "daily", Time: "09:00"}
	const body = "任务 {{需求}}"
	if err = b.SaveTask(task, body, ""); err == nil || !strings.Contains(err.Error(), "需求") {
		t.Fatal("scheduled missing value", err)
	}
	task.Plan = schedule{}
	mustOK(t, b.SaveTask(task, body, ""))
	task, err = getTask(b.store.db, task.ID)
	mustOK(t, err)
	if err = b.DeleteRole(r.ID, r.Revision); err == nil || !strings.Contains(err.Error(), task.Name) {
		t.Fatal("deleted bound role", err)
	}
	if _, err = b.QueueTask(task.ID, ""); err == nil {
		t.Fatal("missing manual parameter")
	}
	values := paramValues{"需求": "订单"}
	preview, err := b.PreviewRoleTurn(roleTurnRequest{ID: r.ID, Revision: r.Revision, Refs: task.Refs, Values: values, Task: &roleTaskPreview{Text: body}})
	mustOK(t, err)
	id, err := b.QueueTaskWithParams(task.ID, task.Revision, values)
	mustOK(t, err)
	c, err := b.ClaimTask(t.Context(), id, task.Revision)
	mustOK(t, err)
	if c.Role == nil || c.Run.Role == nil || c.Run.Role.Name != "Atlas" || c.Run.Role.Revision != r.Revision || c.Text != "任务 订单" || c.Text != preview.Instructions || c.Role.Text != preview.Text {
		t.Fatal("claim", c)
	}
	if strings.Contains(c.Role.Text, "按需资料正文") || strings.Count(c.Role.Text, "阅读 2026-10-01") != 1 {
		t.Fatal(c.Role.Text)
	}
	first := object{"type": "text", "text": c.Text}
	params := object{"input": []any{first}, "codePawRole": c.Role.Request}
	mustOK(t, b.prepareRoleTurn(params))
	docs := params["codePawRole"].(roleDocuments)
	if len(docs) != 1 || strings.Count(first["text"].(string), "第二份") != 1 {
		t.Fatal(first, docs)
	}
	for _, doc := range docs {
		if doc.Text != "按需资料正文 订单" {
			t.Fatal(doc)
		}
	}
	before, err := b.TaskPreview(id, "")
	mustOK(t, err)
	_, err = b.RecordTask(id, runProgress{Status: "failed"})
	mustOK(t, err)
	if _, err = b.roleTurn(c.Role.Request, true); err == nil {
		t.Fatal("reopened old run")
	}
	item := latestResource(t, b, "c")
	item.Text = "新内容"
	mustOK(t, b.SaveResource(item))
	if _, err = b.QueueTask(task.ID, id); !errors.Is(err, errConfirmTask) {
		t.Fatal("accepted stale retry", err)
	}
	after, err := b.TaskPreview(id, "")
	mustOK(t, err)
	if before != after || !strings.Contains(after, "关联正文") || !strings.Contains(after, r.Revision) {
		t.Fatal("history mutated")
	}
}

func TestRoleScheduleApproval(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	task := testTask(t, b)
	task.RoleID = r.ID
	task.Plan = schedule{Kind: "daily", Time: "10:00"}
	mustOK(t, b.SaveTask(task, "执行", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	r.Avatar = "bot-4"
	r.Archived = true
	r.Revision, err = b.SaveRole(r)
	mustOK(t, err)
	item := latestResource(t, b, "a")
	item.Favorite = true
	mustOK(t, b.SaveResource(item))
	mustOK(t, checkTaskRole(b.store.db, task))
	r.Groups[0].Mode = "demand"
	r.Revision, err = b.SaveRole(r)
	mustOK(t, err)
	mustOK(t, b.store.tick(task.Next, true))
	paused, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	if paused.Next != 0 || !paused.Plan.Paused {
		t.Fatal("changed role did not pause schedule")
	}
	if err = b.ManageTask(paused.ID, paused.Revision, "resume"); !errors.Is(err, errConfirmTask) {
		t.Fatal("resumed without review", err)
	}
	snapshot, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	var failed taskRun
	mustOK(t, json.Unmarshal(snapshot.Records["runs"][0], &failed))
	if failed.Status != "failed" || !strings.Contains(failed.Error, "执行角色") {
		t.Fatal(failed)
	}
	mustOK(t, b.SaveTask(paused, "执行", task.Hash))
	reviewed, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	mustOK(t, b.ManageTask(reviewed.ID, reviewed.Revision, "resume"))
	reviewed, err = getTask(b.store.db, task.ID)
	mustOK(t, err)
	id, err := b.QueueTask(reviewed.ID, failed.ID)
	mustOK(t, err)
	c, err := b.ClaimTask(t.Context(), id, reviewed.Revision)
	mustOK(t, err)
	if c.Role == nil || c.Run.Role.Revision != r.Revision {
		t.Fatal(c.Role)
	}
	r.Description = []rolePart{{Text: "新指令"}}
	_, err = b.SaveRole(r)
	mustOK(t, err)
	if _, err = b.roleTurn(c.Role.Request, true); err == nil {
		t.Fatal("accepted a changed role after claim")
	}
}

func TestRoleTodoDeleteAndUnbind(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	mustOK(t, b.SaveTodo(`{"id":"todo","title":"评审","revision":"1","roleId":"atlas"}`, "", true))
	if err := b.DeleteRole(r.ID, r.Revision); err == nil || !strings.Contains(err.Error(), "评审") {
		t.Fatal(err)
	}
	mustOK(t, b.SaveTodo(`{"id":"todo","title":"评审","revision":"2"}`, "1", false))
	mustOK(t, b.DeleteRole(r.ID, r.Revision))
}

func TestRoleNoteAtomicityAndUsages(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	note := resource{ID: "note", Kind: "资源", Name: "经验", Text: "保存这段经验"}
	assertAbsent := func() {
		t.Helper()
		var count int
		mustOK(t, b.store.db.QueryRow("SELECT count(*) FROM resources WHERE id='note'").Scan(&count))
		if count != 0 {
			t.Fatal("orphan note")
		}
	}
	for _, target := range [][2]string{{"stale", "more"}, {r.Revision, "missing"}} {
		if _, err := b.SaveRoleNote(r.ID, target[0], target[1], note); err == nil {
			t.Fatal("unexpected save")
		}
		assertAbsent()
	}
	bad := note
	bad.Params = []parameter{{Name: "日期", Kind: "number"}}
	if _, err := b.SaveRoleNote(r.ID, r.Revision, "more", bad); err == nil {
		t.Fatal("incompatible parameter saved")
	}
	assertAbsent()
	rev, err := b.SaveRoleNote(r.ID, r.Revision, "more", note)
	mustOK(t, err)
	current, err := loadRole(b.store.db, r.ID, rev)
	mustOK(t, err)
	if rev == r.Revision || len(current.Groups[1].Members) != 1 || current.Groups[1].Members[0] != "note" || latestResource(t, b, "note").Text != note.Text {
		t.Fatal(current)
	}
	if _, err = b.RoleUsages(r.ID, r.Revision); !errors.Is(err, errConflict) {
		t.Fatal("stale role", err)
	}
	mustOK(t, b.BindThreadRole("thread-1", r.ID, "设计"))
	mustOK(t, b.SaveTodo(`{"id":"todo","title":"评审","revision":"1","roleId":"atlas"}`, "", true))
	task := testTask(t, b)
	task.RoleID = r.ID
	mustOK(t, b.SaveTask(task, "工作", ""))
	_, err = b.store.db.Exec(`INSERT OR REPLACE INTO session_recovery VALUES(1,'{"initial":{"role":{"id":"atlas"}},"panes":[{"title":"草稿","queue":[{"role":{"id":"atlas"}}]}]}')`)
	mustOK(t, err)
	uses, err := b.RoleUsages(r.ID, rev)
	mustOK(t, err)
	if len(uses) != 5 || uses[0].ID != "thread-1" || uses[1].ID != task.ID || uses[2].Name != "评审" || uses[4].Name != "草稿" {
		t.Fatal(uses)
	}
}
