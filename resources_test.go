package main

import (
	"encoding/json"
	"runtime"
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
func TestResourceGraphAndAccess(t *testing.T) {
	b := testBoard(t, t.TempDir())
	folder := resource{ID: "folder", Name: "服务", Kind: "分组"}
	mustOK(t, b.SaveResource(folder, ""))
	mustOK(t, b.SaveResource(resource{ID: "child", Name: "子分组", Parent: "folder", Kind: "分组"}, ""))
	folder = latestResource(t, b, "folder")
	folder.Parent = "child"
	if b.SaveResource(folder, "") == nil {
		t.Fatal("group cycle")
	}
	mustOK(t, b.SaveResource(resource{ID: "a", Parent: "child", Name: "规范", Kind: "文本资料"}, ""))
	r := resource{ID: "b", Name: "助手", Kind: "提示词", Refs: []string{"a"}}
	mustOK(t, b.SaveResource(r, ""))
	a := latestResource(t, b, "a")
	a.Refs = []string{"b"}
	if b.SaveResource(a, "") == nil || b.DeleteResource(a.ID, a.Revision) == nil {
		t.Fatal("accepted invalid reference")
	}
	a.Refs = nil
	a.Name = "改名"
	mustOK(t, b.SaveResource(a, ""))
	if b.SaveResource(a, "") == nil {
		t.Fatal("accepted stale resource")
	}
	if runtime.GOOS != "windows" {
		return
	}
	r = latestResource(t, b, "b")
	r.Endpoint = "https://example.test/log"
	secret := "Bearer sample-test-credential"
	mustOK(t, b.SaveResource(r, secret))
	r = latestResource(t, b, "b")
	var sealed []byte
	mustOK(t, b.store.db.QueryRow("SELECT protected FROM credentials WHERE id=?", r.Credential).Scan(&sealed))
	restored, err := protectCredential(sealed, true)
	mustOK(t, err)
	if string(restored) != secret || strings.Contains(string(sealed), secret) {
		t.Fatal("incorrect vault data")
	}
	snap, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	raw, err := json.Marshal(snap)
	mustOK(t, err)
	if strings.Contains(string(raw), secret) {
		t.Fatal("credential in snapshot")
	}
	r.Endpoint = "https://different.test/log"
	if b.SaveResource(r, "") == nil {
		t.Fatal("credential rebound to another host")
	}
	r = latestResource(t, b, "b")
	copy := r
	copy.ID, copy.Revision = "copy", ""
	mustOK(t, b.SaveResource(copy, ""))
	copy.ID, copy.Endpoint = "other", "https://example.test/other"
	if b.SaveResource(copy, "") == nil {
		t.Fatal("credential was reused for another path")
	}
	_, err = b.store.db.Exec("DELETE FROM credentials")
	mustOK(t, err)
	if _, err = b.store.readSource(t.Context(), r.ID, r.Revision); err == nil || !strings.Contains(err.Error(), "凭据缺失") {
		t.Fatalf("missing credentials should fail before a request: %v", err)
	}
}

func TestResourceUsedByTodo(t *testing.T) {
	b := testBoard(t, t.TempDir())
	mustOK(t, b.SaveResource(resource{ID: "r", Name: "周报", Kind: "提示词"}, ""))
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
