package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/egoist/mygo"
)

func TestWorkspaceLocationDefaults(t *testing.T) {
	cache, config, dest := t.TempDir(), t.TempDir(), t.TempDir()
	mygo.App.SetPath(mygo.PathCache, cache)
	mygo.App.SetPath(mygo.PathUserData, config)
	t.Cleanup(func() {
		mygo.App.SetPath(mygo.PathCache, "")
		mygo.App.SetPath(mygo.PathUserData, "")
	})
	b := new(Board)
	t.Cleanup(b.closeStore)
	p, err := b.WorkspaceDirectory()
	mustOK(t, err)
	if p.Current != cache || b.store.dir != cache {
		t.Fatal(p)
	}
	b.store.picked = dest
	_, err = b.SetWorkspaceDirectory(dest)
	mustOK(t, err)
	b.closeStore()
	snapshot, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	if !strings.Contains(snapshot.MoveNotice, dest) || snapshot.TemporaryRoot != filepath.Join(dest, "TemporarySessions") {
		t.Fatal("wrong workspace after restart", snapshot.MoveNotice, snapshot.TemporaryRoot)
	}
	for kind, want := range map[string]string{"workspace": dest, "config": config, "previous": cache} {
		got, err := dataFolder(kind)
		mustOK(t, err)
		if got != want {
			t.Fatal(kind, got)
		}
	}
	b.moving.Store(true)
	b.tray.unfinished.Store(1)
	if b.confirmClose(func(opts mygo.MessageOptions) bool {
		if !strings.Contains(opts.Message, "迁移工作目录") || opts.CancelButton != 0 {
			t.Fatal(opts)
		}
		return false
	}) {
		t.Fatal("did not respect cancelled restart")
	}
}

func configuredBoard(t *testing.T, file string) *Board {
	t.Helper()
	s, err := openConfiguredStore(file)
	mustOK(t, err)
	b := &Board{store: s}
	t.Cleanup(b.closeStore)
	return b
}

func TestWorkspaceMove(t *testing.T) {
	src := t.TempDir()
	dst := filepath.Join(t.TempDir(), "工作资料 #1")
	mustOK(t, os.Mkdir(dst, 0700))
	dst, err := filepath.EvalSymlinks(dst)
	mustOK(t, err)
	proposed, err := workspaceDestination(src, dst)
	mustOK(t, err)
	if proposed != dst {
		t.Fatal(proposed)
	}
	file := filepath.Join(t.TempDir(), "workspace-location.json")
	source := testBoard(t, src)
	source.closeStore()
	mustOK(t, (workspacePaths{Current: src}).save(file))
	before := configuredBoard(t, file)
	roleFixture(t, before)
	skill := sampleSkill()
	skill.Edits = &skillEdits{Inline: map[string]string{"scripts/test.py": "example"}}
	mustOK(t, before.SaveResource(skill))
	task := testTask(t, before)
	mustOK(t, before.SaveTask(task, "示例", ""))
	workspace, err := before.NewTemporaryWorkspace()
	mustOK(t, err)
	mustOK(t, os.WriteFile(filepath.Join(workspace, "test.txt"), []byte("file"), 0600))
	external := t.TempDir()
	mustOK(t, before.SetTaskRoot(external))
	bundle, err := before.PutDraftFiles(`[{"kind":"text","name":"笔记","data":"data"}]`)
	mustOK(t, err)
	data, err := json.Marshal(object{"initial": object{"text": "keep " + workspace, "filesId": bundle}, "panes": []object{{"draft": object{"text": "draft"}, "cwd": workspace}, {"draft": object{"text": ""}, "cwd": external}}})
	mustOK(t, err)
	mustOK(t, before.SaveRecovery(string(data)))
	backup, err := before.BackupWorkspace()
	mustOK(t, err)
	seedWebViewState(t, src)
	if _, err = before.SetWorkspaceDirectory(dst); err == nil {
		t.Fatal("accepted an arbitrary path")
	}
	before.store.picked = dst
	_, err = before.SetWorkspaceDirectory(dst)
	mustOK(t, err)
	mustOK(t, before.SaveResource(resource{ID: "late", Name: "退出前最后保存"}))
	before.closeStore()

	after := configuredBoard(t, file)
	paths, err := after.WorkspaceDirectory()
	mustOK(t, err)
	if paths.Current != dst || paths.Pending != "" || paths.Previous != src || after.store.dir != dst || after.store.moveNotice == "" {
		t.Fatal(paths, after.store.dir)
	}
	if latestResource(t, after, "late").Name != "退出前最后保存" {
		t.Fatal("missing late change")
	}
	info, err := after.store.getSkill(skill.ID)
	mustOK(t, err)
	mustOK(t, checkSkill(info))
	if info.Skill.Dir != filepath.Join(dst, "Skills", skill.ID) {
		t.Fatal(info.Skill)
	}
	stored, err := getTask(after.store.db, task.ID)
	mustOK(t, err)
	if stored.Workspace != filepath.Join(dst, "Tasks", task.Name) {
		t.Fatal(stored.Workspace)
	}
	taskFile, err := after.TaskDocument(task.ID)
	mustOK(t, err)
	if taskFile.Text != "示例" {
		t.Fatal(taskFile.Text)
	}
	root, err := after.TaskRoot()
	mustOK(t, err)
	if root != external {
		t.Fatal("external task root changed")
	}
	raw, err := after.SessionRecovery()
	mustOK(t, err)
	var view struct {
		Initial struct{ Text string }
		Panes   []struct{ Cwd string }
	}
	mustOK(t, json.Unmarshal([]byte(raw), &view))
	newCwd := filepath.Join(dst, "TemporarySessions", filepath.Base(workspace))
	if view.Initial.Text != "keep "+workspace || view.Panes[0].Cwd != newCwd || view.Panes[1].Cwd != external {
		t.Fatal(view)
	}
	if _, err = os.Stat(filepath.Join(newCwd, "test.txt")); err != nil {
		t.Fatal(err)
	}
	for _, target := range []string{filepath.Join(dst, "backups", filepath.Base(backup)), filepath.Join(src, "codepaw.db"), filepath.Join(workspace, "test.txt")} {
		if _, err = os.Stat(target); err != nil {
			t.Fatal(err)
		}
	}
	attachments, err := os.ReadDir(filepath.Join(dst, "attachments"))
	mustOK(t, err)
	if len(attachments) == 0 {
		t.Fatal("no attachments")
	}
	checkWebViewState(t, dst)
	fresh, err := after.BackupWorkspace()
	mustOK(t, err)
	if filepath.Dir(fresh) != filepath.Join(dst, "backups") {
		t.Fatal(fresh)
	}
	after.closeStore()
	again := configuredBoard(t, file)
	if again.store.dir != dst || again.store.moveNotice != "" {
		t.Fatal("location not persisted")
	}
}

func TestWorkspaceMoveConditions(t *testing.T) {
	src := t.TempDir()
	file := filepath.Join(t.TempDir(), "workspace-location.json")
	dst := t.TempDir()
	b := testBoard(t, src)
	b.closeStore()
	mustOK(t, (workspacePaths{Current: src}).save(file))
	if _, err := workspaceDestination(src, src); err == nil {
		t.Fatal("same dir")
	}
	nested := filepath.Join(src, "nested")
	mustOK(t, os.Mkdir(nested, 0700))
	if _, err := workspaceDestination(src, nested); err == nil {
		t.Fatal("nested folder")
	}
	current := configuredBoard(t, file)
	other := configuredBoard(t, file)
	current.store.picked = dst
	_, err := current.SetWorkspaceDirectory(dst)
	mustOK(t, err)
	cancelled, err := current.SetWorkspaceDirectory("")
	mustOK(t, err)
	if cancelled.Pending != "" {
		t.Fatal(cancelled)
	}
	current.store.picked = dst
	_, err = current.SetWorkspaceDirectory(dst)
	mustOK(t, err)
	current.closeStore()
	if err = applyWorkspaceMove(file); err == nil {
		t.Fatal("moved a live workspace")
	}
	other.closeStore()
	mustOK(t, os.WriteFile(filepath.Join(dst, "keep.txt"), []byte("keep"), 0600))
	next, err := workspaceDestination(src, dst)
	mustOK(t, err)
	resolved, err := filepath.EvalSymlinks(dst)
	mustOK(t, err)
	if next != filepath.Join(resolved, displayName) {
		t.Fatal(next)
	}
	fallback := configuredBoard(t, file)
	if fallback.store.dir != src || !strings.Contains(fallback.store.moveNotice, "迁移失败") {
		t.Fatal(fallback.store.moveNotice)
	}
	data, err := os.ReadFile(filepath.Join(dst, "keep.txt"))
	mustOK(t, err)
	if string(data) != "keep" {
		t.Fatal("overwrote existing content")
	}
	fallback.closeStore()
	missing := filepath.Join(dst, "unavailable")
	mustOK(t, (workspacePaths{Current: missing}).save(file))
	if _, err = openConfiguredStore(file); err == nil {
		t.Fatal("opened a missing drive")
	}
	if _, err = os.Stat(missing); !os.IsNotExist(err) {
		t.Fatal("created empty workspace")
	}
}
