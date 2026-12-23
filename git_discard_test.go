package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestGitDiscard(t *testing.T) {
	root := newGitFixture(t)
	ctx := t.Context()
	b := new(Board)
	git := func(args ...string) string {
		t.Helper()
		out, err := runGit(ctx, root, "", 4096, args...)
		mustOK(t, err)
		return out
	}
	write := func(path, text string) {
		t.Helper()
		mustOK(t, os.WriteFile(filepath.Join(root, path), []byte(text), 0600))
	}
	check := func(path, want string) {
		t.Helper()
		got, err := os.ReadFile(filepath.Join(root, path))
		mustOK(t, err)
		if string(got) != want {
			t.Fatalf("%s = %q, want %q", path, got, want)
		}
	}
	status := func() gitStatus {
		t.Helper()
		s, err := b.GitStatus(ctx, root)
		mustOK(t, err)
		return s
	}
	const part = "-部分 [1].txt"
	write(part, "original")
	write("other", "base")
	write("deleted", "restored")
	git("add", ".")
	git("commit", "-qm", "initial")
	write(part, "staged")
	write("staged-only", "keep")
	git("add", ".")
	write(part, "local")
	write("other", "first")
	write("new", "untracked")
	mustOK(t, os.Remove(filepath.Join(root, "deleted")))
	s := status()
	for _, paths := range [][]string{nil, {"new"}, {"staged-only"}, {"../other"}, {"other", "other"}, {"other", "new"}} {
		if _, err := b.GitDiscardStamp(ctx, root, s.Version, paths); err == nil {
			t.Fatalf("accepted unsafe paths: %q", paths)
		}
	}
	one := []string{part}
	stamp, err := b.GitDiscardStamp(ctx, root, s.Version, one)
	mustOK(t, err)
	if err := b.GitDiscard(ctx, root, s.Version, []string{"other"}, stamp); err == nil {
		t.Fatal("accepted a different selection")
	}
	mustOK(t, b.GitDiscard(ctx, root, s.Version, one, stamp))
	check(part, "staged")
	check("other", "first")
	if git("show", ":"+part) != "staged" {
		t.Fatal("discard changed the index")
	}
	batch := []string{"deleted", "other"}
	if _, err := b.GitDiscardStamp(ctx, root, s.Version, batch); err == nil {
		t.Fatal("accepted stale status")
	}
	s = status()
	stamp, err = b.GitDiscardStamp(ctx, root, s.Version, batch)
	mustOK(t, err)
	write("other", "later")
	if err := b.GitDiscard(ctx, root, s.Version, batch, stamp); err == nil {
		t.Fatal("overwrote an edit made while confirming")
	}
	if _, err := os.Stat(filepath.Join(root, "deleted")); !os.IsNotExist(err) {
		t.Fatal("partially restored a stale batch")
	}
	check("other", "later")
	stamp, err = b.GitDiscardStamp(ctx, root, s.Version, batch)
	mustOK(t, err)
	mustOK(t, b.GitDiscard(ctx, root, s.Version, batch, stamp))
	check("other", "base")
	check("deleted", "restored")
	check("new", "untracked")
	check("staged-only", "keep")
	if git("diff", "--name-only") != "" || git("show", ":staged-only") != "keep" {
		t.Fatal("unexpected index or worktree after discard")
	}
}

func TestGitDiscardBlockedDirectory(t *testing.T) {
	root := newGitFixture(t)
	mustOK(t, os.WriteFile(filepath.Join(root, "dir"), []byte("untracked"), 0600))
	s := gitStatus{Root: root, Files: []gitFile{{Path: "dir/file", Kind: "D", Discardable: true}}}
	if _, err := discardStamp(t.Context(), s, []string{"dir/file"}); err == nil {
		t.Fatal("restore would overwrite an untracked parent")
	}
}
