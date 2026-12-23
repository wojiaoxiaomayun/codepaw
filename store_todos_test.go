package main

import (
	"errors"
	"path/filepath"
	"testing"
)

func TestTodoImportAndConcurrentWrites(t *testing.T) {
	dir := t.TempDir()
	b := testBoard(t, dir)
	raw := `{"id":"1","revision":"a","title":"a","files":{"id":"bundle","names":["周报"]},"queue":{"at":1,"wasDone":true},"run":{"key":"s","status":"done"}}`
	attachments := `[{"kind":"text","name":"周报","data":"original"}]`
	if b.ImportTodos([]string{`{"id":"2","title":"initial"}`, raw}, 2) == nil {
		t.Fatal("missing attachment accepted")
	}
	snapshot, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	if len(snapshot.Records["todos"]) != 0 || snapshot.State["todosImported"] != "" {
		t.Fatal("partial cutover")
	}
	mustOK(t, b.PutTodoFiles("bundle", attachments))
	mustOK(t, b.ImportTodos([]string{raw}, 2))
	b2 := testBoard(t, dir)
	mustOK(t, b2.ImportTodos([]string{raw}, 6))
	snapshot, err = b2.WorkspaceChanges(0)
	mustOK(t, err)
	if snapshot.State["concurrency"] != "2" || len(snapshot.Records["todos"]) != 1 || string(snapshot.Records["todos"][0]) != raw {
		t.Fatal(snapshot)
	}
	files, err := b2.TodoFiles("bundle")
	mustOK(t, err)
	if files != attachments {
		t.Fatal(files)
	}
	mustOK(t, b.SaveTodo(`{"id":"1","revision":"b","title":"new"}`, "a", false))
	if !errors.Is(b2.DeleteTodo("1", "a"), errConflict) {
		t.Fatal("stale delete")
	}
	if !errors.Is(b2.SaveTodo(raw, "a", false), errConflict) {
		t.Fatal("stale update")
	}
	mustOK(t, b2.DeleteTodo("1", "b"))
}
func TestSharedExecutionSlots(t *testing.T) {
	dir := t.TempDir()
	b := testBoard(t, dir)
	mustOK(t, b.ImportTodos(nil, 2))
	other := testBoard(t, dir)
	for i, c := range []struct {
		slot         int
		path, thread string
		ok           bool
	}{
		{0, dir, "a", true}, {1, filepath.Join(dir, "."), "b", false}, {1, dir + "2", "a", false}, {2, dir + "2", "b", false}, {1, dir + "2", "b", true},
	} {
		ok, err := other.ReserveSlot(c.slot, c.path, c.thread, c.path)
		mustOK(t, err)
		if ok != c.ok {
			t.Fatal(i)
		}
	}
	mustOK(t, other.ReleaseSlot(dir))
}
