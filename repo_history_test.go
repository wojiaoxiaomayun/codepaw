package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestGitHistoryPagination(t *testing.T) {
	root := newGitFixture(t)
	ctx := t.Context()
	b := new(Board)
	var data strings.Builder
	for i := range 107 {
		msg := fmt.Sprintf("row-%03d", i)
		fmt.Fprintf(&data, "commit refs/heads/topic\ncommitter Board Test <board@example.invalid> %d +0000\ndata %d\n%s\n\n", 1704067200+i, len(msg), msg)
	}
	_, err := runGit(ctx, root, data.String(), 4096, "fast-import", "--quiet")
	mustOK(t, err)
	first, err := b.RepoHistory(ctx, root, historyQuery{})
	mustOK(t, err)
	if first.Next != 100 || len(first.Entries) != 100 {
		t.Fatalf("page 1: %d entries, next %d", len(first.Entries), first.Next)
	}
	next, err := b.RepoHistory(ctx, root, historyQuery{Cursor: first.Next, Snapshot: first.Snapshot})
	mustOK(t, err)
	if next.Next != 0 || len(next.Entries) != 7 || next.Entries[0].ID != first.Entries[99].Parents[0] || next.Entries[6].Message != "row-000" {
		t.Fatal(next)
	}
	filtered, err := b.RepoHistory(ctx, root, historyQuery{Search: "ROW-000", Day: "2023-12-31", Zone: "America/New_York"})
	mustOK(t, err)
	if len(filtered.Entries) != 1 || filtered.Entries[0].ID != next.Entries[6].ID {
		t.Fatal(filtered)
	}
}

func TestGitHistory(t *testing.T) {
	root := newGitFixture(t)
	ctx := t.Context()
	b := new(Board)
	git := func(args ...string) string {
		t.Helper()
		raw, err := runGit(ctx, root, "", 1<<20, args...)
		mustOK(t, err)
		return strings.TrimSpace(raw)
	}
	page, err := b.RepoHistory(ctx, root, historyQuery{})
	mustOK(t, err)
	if len(page.Entries) != 0 {
		t.Fatal(page)
	}
	write := func(path, body string) { mustOK(t, os.WriteFile(filepath.Join(root, path), []byte(body), 0600)) }
	write("old name.txt", "first\nsecond\n")
	git("add", ".")
	git("commit", "-qm", "起点", "-m", "第二行")
	first := git("rev-parse", "HEAD")
	git("checkout", "-qb", "feature")
	git("mv", "old name.txt", "new name.txt")
	git("commit", "-qm", "改名")
	renamed := git("rev-parse", "HEAD")
	git("checkout", "-q", "topic")
	write("master.txt", "master\n")
	git("add", ".")
	git("commit", "-qm", "main")
	main := git("rev-parse", "HEAD")
	git("merge", "-q", "--no-ff", "feature", "-m", "merge")
	head := git("rev-parse", "HEAD")
	git("tag", "-a", "demo", "-m", "demo", first)
	git("update-ref", "refs/remotes/origin/feature", renamed)
	page, err = b.RepoHistory(ctx, root, historyQuery{})
	mustOK(t, err)
	if len(page.Entries) != 4 || len(page.Entries[0].Parents) != 2 || page.Entries[0].Parents[0] != main || page.Head != head ||
		page.Refs["refs/tags/demo"] != first || page.Refs["refs/remotes/origin/feature"] != renamed || !strings.Contains(page.Entries[3].Message, "第二行") {
		t.Fatal(page)
	}
	filter, err := b.RepoHistory(ctx, root, historyQuery{Ref: "refs/heads/feature", Search: "改名"})
	mustOK(t, err)
	if len(filter.Entries) != 1 || filter.Entries[0].ID != renamed {
		t.Fatal(filter)
	}
	files, err := b.HistoryFiles(ctx, root, historyRange{To: head})
	mustOK(t, err)
	if files.Base != main || len(files.Files) != 1 || files.Files[0].Kind != "R" || files.Files[0].From != "old name.txt" {
		t.Fatal(files)
	}
	patch, err := b.HistoryPatch(ctx, root, historyRange{To: first}, "old name.txt", "")
	mustOK(t, err)
	if !strings.Contains(patch.Text, "+first") {
		t.Fatal(patch)
	}
	files, err = b.HistoryFiles(ctx, root, historyRange{From: first, To: head})
	mustOK(t, err)
	if len(files.Files) != 2 {
		t.Fatal(files)
	}
	patch, err = b.HistoryPatch(ctx, root, historyRange{From: head, To: first}, "master.txt", "")
	mustOK(t, err)
	if !strings.Contains(patch.Text, "-master") {
		t.Fatal(patch)
	}
	write("master.txt", "local\n")
	patch, err = b.HistoryPatch(ctx, root, historyRange{From: head, To: "WORKTREE"}, "master.txt", "")
	mustOK(t, err)
	if !strings.Contains(patch.Text, "+local") {
		t.Fatal(patch)
	}
	mustOK(t, b.CreateHistoryRef(ctx, root, first, "branch", "test/old"))
	mustOK(t, b.CreateHistoryRef(ctx, root, renamed, "tag", "v1"))
	if git("rev-parse", "HEAD") != head || git("rev-parse", "test/old") != first || git("rev-parse", "v1") != renamed {
		t.Fatal("changed branch")
	}
	if _, err = b.RepoHistory(ctx, root, historyQuery{Cursor: 1, Snapshot: page.Snapshot}); err == nil {
		t.Fatal("pagination accepted stale refs")
	}
	if err = b.CreateHistoryRef(ctx, root, first, "tag", "v1"); err == nil {
		t.Fatal("overwrote tag")
	}
	if _, err = b.HistoryFiles(ctx, root, historyRange{To: "--stat"}); err == nil {
		t.Fatal("invalid revision accepted")
	}
	if _, err = b.HistoryPatch(ctx, root, historyRange{To: first}, "../secret", ""); err == nil {
		t.Fatal("path escape accepted")
	}
}

func TestSvnHistory(t *testing.T) {
	p := newSvnFixture(t)
	ctx := t.Context()
	p.write(p.root, "src/one.txt", "changed\n")
	const added = "src/说明 @ 100%.txt"
	p.write(p.root, added, "added 中文\n")
	p.run(p.root, "add", svnTarget(added))
	p.run(p.root, "propset", "note", "yes", svnTarget(added))
	p.run(p.root, "delete", "src/two.txt")
	p.run(p.root, "propset", "note", "type", "src/three.txt")
	p.run(p.root, "ci", "-m", "update")
	p.run(p.root, "up")
	page, err := p.RepoHistory(ctx, p.root, historyQuery{})
	mustOK(t, err)
	if len(page.Entries) != 2 || page.Entries[0].ID != "2" || page.Entries[0].Message != "update" {
		t.Fatal(page)
	}
	one, err := p.RepoHistory(ctx, p.root, historyQuery{Cursor: 1, Search: "r1"})
	mustOK(t, err)
	if len(one.Entries) != 1 || one.Entries[0].ID != "1" {
		t.Fatal(one)
	}
	files, err := p.HistoryFiles(ctx, p.root, historyRange{To: "2"})
	mustOK(t, err)
	if files.Base != "1" || len(files.Files) != 4 || files.Files[3].Path != added {
		t.Fatalf("%+v", files)
	}
	for _, test := range []struct{ from, to, file, want string }{
		{"1", "2", added, "+added 中文"}, {"2", "1", added, "note"},
		{"", "1", "src/two.txt", "+base"}, {"1", "2", "src/two.txt", "-base"}, {"2", "1", "src/two.txt", "+base"},
		{"1", "2", "src/one.txt", "+changed"}, {"1", "2", "src/three.txt", "note"},
	} {
		patch, err := p.HistoryPatch(ctx, p.root, historyRange{From: test.from, To: test.to}, test.file, "")
		mustOK(t, err)
		if !strings.Contains(patch.Text+patch.Properties, test.want) {
			t.Fatalf("%+v: %+v", test, patch)
		}
	}
	p.write(p.root, "src/one.txt", "working\n")
	files, err = p.HistoryFiles(ctx, p.root, historyRange{From: "2", To: "WORKTREE"})
	mustOK(t, err)
	if len(files.Files) != 1 || files.Files[0].Path != "src/one.txt" {
		t.Fatal(files)
	}
	if _, err = p.HistoryFiles(ctx, p.root, historyRange{To: "HEAD"}); err == nil {
		t.Fatal("symbolic revision accepted")
	}
	sub := filepath.Join(filepath.Dir(p.root), "sub")
	url := strings.TrimSpace(p.run(p.root, "info", "--show-item", "url", "."))
	p.run(p.root, "checkout", url+"/src", sub)
	files, err = p.HistoryFiles(ctx, sub, historyRange{To: "1"})
	mustOK(t, err)
	if len(files.Files) < 3 || files.Files[0].Path != "one.txt" {
		t.Fatal(files)
	}
	patch, err := p.HistoryPatch(ctx, sub, historyRange{From: "0", To: "1"}, "one.txt", "")
	mustOK(t, err)
	if !strings.Contains(patch.Text, "+base") {
		t.Fatal(patch)
	}
}
