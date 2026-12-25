package main

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestFileRules(t *testing.T) {
	dir := t.TempDir()
	b := testBoard(t, dir)
	project := t.TempDir()
	names := []string{"计划.Xmind", "demo.htm", "data.csv", "report.PPTX", "notes.md", "img.webp"}
	for _, name := range names {
		mustOK(t, os.WriteFile(filepath.Join(project, name), []byte("document"), 0600))
	}
	index, err := b.fileRules()
	mustOK(t, err)
	if index["html"].Method != "browser" || !index["html"].Diff || index["pptx"].Method != "system" || index["pptx"].Diff {
		t.Fatal(index)
	}
	if got := b.ExistingDocuments(project, names); !slices.Equal(got, []string{"demo.htm", "report.PPTX", "notes.md", "img.webp"}) {
		t.Fatal(got)
	}
	rules := []fileRule{
		{Extensions: []string{"csv", "xmind"}, Method: "browser", Diff: false},
		{Extensions: []string{"pptx"}, Method: "system", Diff: true},
	}
	mustOK(t, b.SaveFileRules(rules, ""))
	if err := b.SaveFileRules([]fileRule{}, ""); !errors.Is(err, errConflict) {
		t.Fatal("stale save did not conflict", err)
	}
	other := testBoard(t, dir)
	snap, err := other.WorkspaceChanges(0)
	mustOK(t, err)
	raw := snap.State[fileRulesKey]
	if raw == "" {
		t.Fatal("missing rules")
	}
	if got := other.ExistingDocuments(project, names); !slices.Equal(got, []string{"计划.Xmind", "data.csv", "report.PPTX"}) {
		t.Fatal(got)
	}
	if err := other.OpenDocument(project, "demo.htm"); err == nil {
		t.Fatal("deleted rule still active")
	}
	mustOK(t, other.SaveFileRules([]fileRule{}, raw))
	if got := b.ExistingDocuments(project, names); len(got) != 0 {
		t.Fatal(got)
	}
	if err := b.SaveFileRules(rules, raw); !errors.Is(err, errConflict) {
		t.Fatal("stale settings overwrite", err)
	}
}

func TestFileRuleValidation(t *testing.T) {
	b := testBoard(t, t.TempDir())
	project := t.TempDir()
	exe := filepath.Join(project, "unselected.exe")
	mustOK(t, os.WriteFile(exe, []byte("dummy"), 0600))
	rule := fileRule{Extensions: []string{"csv"}, Method: "app", App: exe}
	for _, list := range [][]fileRule{
		nil, {rule}, {{Method: "system"}}, {{Extensions: []string{"csv"}, Method: "unknown"}},
		{{Extensions: []string{"a", "a"}, Method: "browser"}},
		{{Extensions: []string{"a"}, Method: "browser"}, {Extensions: []string{"a"}, Method: "system"}},
		{{Extensions: []string{"csv"}, Method: "system", App: exe}},
	} {
		if err := b.SaveFileRules(list, ""); err == nil {
			t.Fatalf("accepted %+v", list)
		}
	}
	if err := b.SaveProfile(fileRulesKey, "[]", ""); err == nil {
		t.Fatal("generic profile may not set file rules")
	}
	for _, ext := range []string{"exe", "lnk", "cmd", "hta", "url", "js", "ps1", "com", "reg", "pptm", "bat", "docx.exe", "*", "../a", "html ", "EXE"} {
		if err := b.SaveFileRules([]fileRule{{Extensions: []string{ext}, Method: "system"}}, ""); err == nil {
			t.Fatalf("accepted %s", ext)
		}
	}
	if err := b.OpenFileWith(t.Context(), project, "unselected.exe", "system"); err == nil {
		t.Fatal("temporary open accepted executable")
	}
	if err := b.OpenFileWith(t.Context(), project, "../other.csv", "browser"); err == nil {
		t.Fatal("temporary open outside project")
	}
	if err := b.RevealDocument(project, "../other.csv"); err == nil {
		t.Fatal("reveal outside project")
	}
	b.fileApps.Store(exe, true)
	mustOK(t, b.SaveFileRules([]fileRule{rule}, ""))
	b.fileApps.Delete(exe)
	snap, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	rule.Diff = true
	mustOK(t, b.SaveFileRules([]fileRule{rule}, snap.State[fileRulesKey]))
	mustOK(t, os.Remove(exe))
	mustOK(t, os.WriteFile(filepath.Join(project, "file.csv"), []byte("test"), 0600))
	if err := b.OpenDocument(project, "file.csv"); err == nil {
		t.Fatal("missing app should not launch")
	}
}
