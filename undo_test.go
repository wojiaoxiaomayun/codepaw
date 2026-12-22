package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func checkPatchUndo(t *testing.T, b *Board, root, thread string, events <-chan string) {
	t.Helper()
	b.undo.bind(thread, root)
	path := filepath.Join(root, "restore.txt")
	if err := os.WriteFile(path, []byte("before\n"), 0600); err != nil {
		t.Fatal(err)
	}
	body, _ := json.Marshal(object{"threadId": thread, "access": "full", "input": []object{{"type": "text", "text": "board-undo-fixture"}}})
	if _, err := b.Request(context.Background(), "turn/start", string(body)); err != nil {
		t.Fatal(err)
	}
	timeout := time.After(25 * time.Second)
	for {
		select {
		case line := <-events:
			var ev struct {
				Method string
				Undo   struct {
					ID    string
					Paths []string
				} `json:"codePawUndo"`
			}
			_ = json.Unmarshal([]byte(line), &ev)
			if ev.Method != "turn/completed" {
				continue
			}
			got, _ := os.ReadFile(path)
			if strings.TrimSpace(string(got)) != "after" || ev.Undo.ID == "" {
				t.Fatalf("patch: %q, undo: %+v", got, ev.Undo)
			}
			if err := b.Undo(ev.Undo.ID, ev.Undo.Paths); err != nil {
				t.Fatal(err)
			}
			got, _ = os.ReadFile(path)
			if string(got) != "before\n" {
				t.Fatalf("restored %q", got)
			}
			return
		case <-timeout:
			t.Fatal("patch timeout")
		}
	}
}

func TestUndoDelayedStart(t *testing.T) {
	after := fileVersion{true, 0600, []byte("after\n")}
	const diff = "diff --git a/f b/f\nindex 90be1f3056c4f471f977a28497b8d4b392c55a02..294186e497a23bf3fbfde12aacc7f720f668fe9a\n--- a/f\n+++ b/f\n@@ -1 +1 @@\n-before\n+after\n"
	record := turnUndo{cwd: t.TempDir(), files: map[string]*fileUndo{"f": {after, after}}, blocked: map[string]bool{}, diff: diff}
	record.verifyDiff()
	if string(record.files["f"].before.data) != "before\n" {
		t.Fatal("missing before-image")
	}
	record.diff = diff
	record.files["f"].after.data = []byte("later\n")
	record.verifyDiff()
	if !record.blocked["f"] {
		t.Fatal("unverified change allowed")
	}
}

func TestUndo(t *testing.T) {
	root := t.TempDir()
	b := new(Board)
	b.undo.bind("a", root)
	event := func(method string, p object) string {
		p["threadId"] = "a"
		p["turnId"] = "one"
		p["turn"] = object{"id": "one"}
		raw, _ := json.Marshal(object{"method": method, "params": p})
		return b.undo.observe(string(raw))
	}
	write := func(path, text string) {
		if err := os.WriteFile(filepath.Join(root, path), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	check := func(path, text string) {
		data, err := os.ReadFile(filepath.Join(root, path))
		if err != nil || string(data) != text {
			t.Fatalf("%s got %q %v", path, data, err)
		}
	}
	write("a", "earlier edits\r\n")
	write("b", "deleted\n")
	write("old", "moved\n")
	event("turn/started", object{})
	item := object{"id": "step", "type": "fileChange", "status": "inProgress", "changes": []object{
		{"path": "a", "kind": object{"type": "update"}},
		{"path": "b", "kind": object{"type": "delete"}},
		{"path": "c", "kind": object{"type": "add"}},
		{"path": "old", "kind": object{"type": "update", "move_path": "new"}},
		{"path": "../outside", "kind": object{"type": "update"}},
	}}
	event("item/started", object{"item": item})
	write("a", "updated\n")
	if err := os.Remove(filepath.Join(root, "b")); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(filepath.Join(root, "old"), filepath.Join(root, "new")); err != nil {
		t.Fatal(err)
	}
	write("c", "added\n")
	item["status"] = "completed"
	event("item/completed", object{"item": item})
	var result struct {
		Undo struct {
			ID    string
			Paths []string
		} `json:"codePawUndo"`
	}
	_ = json.Unmarshal([]byte(event("turn/completed", object{})), &result)
	id := result.Undo.ID
	if len(result.Undo.Paths) != 5 || id == "" {
		t.Fatal(result)
	}
	if b.Undo(id, []string{"../outside"}) == nil || b.Undo(id, []string{"new"}) == nil {
		t.Fatal("unsafe path or partial move")
	}
	write("a", "unrelated edit")
	if !errors.Is(b.Undo(id, []string{"b", "c", "a"}), errUndoChanged) {
		t.Fatal("stale snapshot not rejected")
	}
	check("a", "unrelated edit")
	check("c", "added\n")
	if _, err := os.Stat(filepath.Join(root, "b")); !os.IsNotExist(err) {
		t.Fatal("partial restore")
	}
	if err := b.Undo(id, []string{"c"}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "c")); !os.IsNotExist(err) {
		t.Fatal("added file remains")
	}
	if b.Undo(id, []string{"c"}) == nil {
		t.Fatal("repeat")
	}
	write("a", "updated\n")
	if err := b.Undo(id, []string{"a", "b", "new", "old"}); err != nil {
		t.Fatal(err)
	}
	check("a", "earlier edits\r\n")
	check("b", "deleted\n")
	check("old", "moved\n")
}
