package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestGitBranches(t *testing.T) {
	p := newGitPair(t)
	ctx := t.Context()
	list := func() gitBranchList {
		t.Helper()
		s, err := p.GitBranches(ctx, p.local)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	if s, err := p.GitBranches(ctx, t.TempDir()); err != nil || s.Root != "" {
		t.Fatal("non-repository", s, err)
	}
	p.git(p.local, "branch", "feature/中文")
	p.git(p.local, "remote", "set-head", "team", "release/test")
	s := list()
	if s.Current != "topic" || s.Dirty || s.Blocked || len(s.Branches) != 2 || s.Branches[0].Name != "feature/中文" || s.Branches[1].Remote != "team" || s.Branches[1].Name != "release/test" {
		t.Fatal(s)
	}
	change := func(ref string) error { return p.GitSwitch(ctx, p.local, s.Version, ref) }
	if err := change("HEAD~1"); err == nil {
		t.Fatal("unlisted input accepted")
	}
	requireBlocked := func(ref string) {
		t.Helper()
		if err := change(ref); err != errGitSwitchDirty {
			t.Fatalf("expected uncommitted changes to block %s, got %v", ref, err)
		}
	}
	// New file after opening a clean menu, then the same untracked file
	// after reopening it. Neither local nor remote branches may be switched.
	p.write(p.local, "draft.txt", "staged\n")
	requireBlocked("refs/heads/feature/中文")
	s = list()
	requireBlocked("refs/remotes/team/release/test")
	p.git(p.local, "add", "draft.txt")
	s = list()
	requireBlocked("refs/heads/feature/中文")
	p.write(p.local, "draft.txt", "working\n")
	s = list()
	requireBlocked("refs/heads/feature/中文")
	if !s.Dirty || s.Current != "topic" || p.git(p.local, "show", ":draft.txt") != "staged" {
		t.Fatal("branch or index changed", s)
	}
	// Commit only the index. The remaining unstaged edit must still block.
	p.git(p.local, "commit", "-qm", "stage only")
	s = list()
	requireBlocked("refs/heads/feature/中文")
	if got, err := os.ReadFile(filepath.Join(p.local, "draft.txt")); err != nil || string(got) != "working\n" {
		t.Fatal("lost working file", err)
	}
	p.git(p.local, "commit", "-qam", "complete")
	if err := change("refs/heads/feature/中文"); err == nil {
		t.Fatal("stale status accepted")
	}
	s = list()
	if err := change("refs/heads/feature/中文"); err != nil {
		t.Fatal(err)
	}
	s = list()
	if s.Current != "feature/中文" || s.Dirty {
		t.Fatal("incorrect checkout", s)
	}
	if err := change("refs/remotes/team/release/test"); err != nil {
		t.Fatal(err)
	}
	if s = list(); s.Current != "release/test" || len(s.Branches) != 2 || p.status().Upstream != "team/release/test" {
		t.Fatal(s)
	}
	if p.git(p.local, "show", "topic:draft.txt") != "working" {
		t.Fatal("lost committed work")
	}
}

func TestGitSwitchKeepsFiles(t *testing.T) {
	p := gitPair{T: t, Board: new(Board), local: newGitFixture(t)}
	p.write(p.local, "file.txt", "v1\n")
	p.git(p.local, "add", "file.txt")
	p.git(p.local, "commit", "-qm", "base")
	p.git(p.local, "branch", "base")
	p.write(p.local, "file.txt", "v2\n")
	p.git(p.local, "commit", "-qam", "changed")
	p.write(p.local, "file.txt", "work\n")
	s, err := p.GitBranches(t.Context(), p.local)
	if err != nil {
		t.Fatal(err)
	}
	if err := p.GitSwitch(t.Context(), p.local, s.Version, "refs/heads/base"); err != errGitSwitchDirty {
		t.Fatal("expected a clean-worktree check before invoking Git", err)
	}
	if got, err := os.ReadFile(filepath.Join(p.local, "file.txt")); err != nil || string(got) != "work\n" || p.status().Branch != "topic" {
		t.Fatal("lost work", err)
	}
}
