package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func newGitFixture(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	initTestGit(t, root)
	return root
}

func initTestGit(t *testing.T, root string) {
	t.Helper()
	if _, err := gitPath(); err != nil {
		t.Skip(err)
	}
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_COUNT", "0")
	for _, args := range [][]string{{"init", "-q", "-b", "topic"}, {"config", "user.name", "Board Test"}, {"config", "user.email", "board@example.invalid"}, {"config", "core.autocrlf", "false"}, {"config", "core.hooksPath", filepath.Join(root, "empty-hooks")}} {
		if _, err := runGit(t.Context(), root, "", 1024, args...); err != nil {
			t.Fatal(err)
		}
	}
}

func TestGitPending(t *testing.T) {
	root := newGitFixture(t)
	b := new(Board)
	cwd := filepath.Join(root, "web")
	mustOK(t, os.Mkdir(cwd, 0700))
	check := func(want gitPending) {
		t.Helper()
		got, err := b.GitPending(t.Context(), cwd)
		mustOK(t, err)
		if got != want {
			t.Fatalf("pending %+v, want %+v", got, want)
		}
	}
	write := func(path, text string) {
		t.Helper()
		mustOK(t, os.WriteFile(filepath.Join(root, path), []byte(text), 0600))
	}
	git := func(args ...string) {
		t.Helper()
		_, err := runGit(t.Context(), root, "", 4096, args...)
		mustOK(t, err)
	}
	check(gitPending{Branch: "topic"})
	write(".gitignore", "*.log\n")
	write("debug.log", "ignored")
	write("文件 A", "initial")
	git("add", ".")
	check(gitPending{Branch: "topic", Total: 2, Staged: 2})
	git("commit", "-qm", "initial")
	check(gitPending{Branch: "topic"})
	git("checkout", "-qb", "feature/header")
	git("mv", "文件 A", "文件 B")
	write("文件 B", "edited after staging")
	write("web/index.ts", "new")
	check(gitPending{Branch: "feature/header", Total: 2, Staged: 1, Unstaged: 2})
	git("add", ".")
	git("commit", "-qm", "updated")
	check(gitPending{Branch: "feature/header"})
	git("checkout", "-q", "--detach")
	head, err := runGit(t.Context(), root, "", 128, "rev-parse", "HEAD")
	mustOK(t, err)
	check(gitPending{Branch: "HEAD · " + head[:8]})
	got := pendingCounts([]gitFile{{Path: "conflict", Kind: "U"}, {Path: "deleted", Kind: "D"}})
	if got != (gitPending{Total: 2, Conflicts: 1, Unstaged: 1}) {
		t.Fatal(got)
	}
}

func TestGitWorkspace(t *testing.T) {
	root := newGitFixture(t)
	b := new(Board)
	ctx := context.Background()
	status := func() gitStatus {
		s, err := b.GitStatus(ctx, root)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	write := func(name, content string) {
		if err := os.WriteFile(filepath.Join(root, name), []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	patch := func(path string, staged bool) gitPatch {
		p, err := b.GitDiff(ctx, root, path, staged)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	stage := func(name string, v bool) {
		if err := b.GitStage(ctx, root, name, v, status().Version); err != nil {
			t.Fatal(err)
		}
	}
	if s := status(); s.Branch != "topic" || len(s.Files) != 0 {
		t.Fatal(s)
	}
	const path = "-中文 [1].txt"
	write(path, "first\n")
	write(".env.local", "never share\n")
	write("blob.bin", "abc\x00abc")
	if p := patch(path, false); !strings.Contains(p.Text, "+first") {
		t.Fatal(p)
	}
	if p := patch("blob.bin", false); p.Note == "" || p.Text != "" {
		t.Fatal(p)
	}
	if _, err := b.GitDiff(ctx, root, "../not-a-change", false); err == nil {
		t.Fatal("unlisted path")
	}
	text, omitted, err := gitDraftInput(ctx, status())
	if err != nil || strings.Contains(text, "never share") || omitted != 2 || !strings.Contains(text, "+first") {
		t.Fatal(text, omitted, err)
	}
	stage(path, true)
	stage(path, false)
	stage(path, true)
	write(path, "second\n")
	if p := patch(path, true); !strings.Contains(p.Text, "+first") {
		t.Fatal(p)
	}
	if p := patch(path, false); !strings.Contains(p.Text, "-first\n+second") {
		t.Fatal(p)
	}
	text, _, err = gitDraftInput(ctx, status())
	if err != nil || !strings.Contains(text, "+first") || strings.Contains(text, "second") || strings.Contains(text, "blob.bin") {
		t.Fatal(text, err)
	}
	version := status().Version
	stage(path, true)
	if _, err := b.GitCommit(ctx, root, version, "stale"); err == nil {
		t.Fatal("accepted a different index")
	}
	if id, err := b.GitCommit(ctx, root, status().Version, "本地提交\n\n测试"); err != nil || id == "" {
		t.Fatal(id, err)
	}
	if len(status().Files) != 2 {
		t.Fatal("unexpected committed files")
	}
	if _, err := runGit(ctx, root, "", 4096, "mv", "--", path, "new.txt"); err != nil {
		t.Fatal(err)
	}
	if f, err := status().find("new.txt", true); err != nil || f.From != path || f.Kind != "R" {
		t.Fatal(f, err)
	}
	if p := patch("new.txt", true); !strings.Contains(p.Text, "rename from") {
		t.Fatal(p)
	}
	if err := b.GitUnstageAll(ctx, root, status().Version); err != nil {
		t.Fatal(err)
	}
	if f, err := status().find("new.txt", false); err != nil || f.Kind != "?" {
		t.Fatal("rename target should remain untracked", f, err)
	}
	if p := patch(path, false); !strings.Contains(p.Text, "-second") {
		t.Fatal(p)
	}
}

func TestGitNonRepo(t *testing.T) {
	if _, err := new(Board).GitStatus(t.Context(), t.TempDir()); err == nil {
		t.Fatal("non-repository accepted")
	}
}

func TestGitStageAll(t *testing.T) {
	root := newGitFixture(t)
	b := new(Board)
	ctx := t.Context()
	status := func() gitStatus {
		s, err := b.GitStatus(ctx, root)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	write := func(path, text string) {
		if err := os.WriteFile(filepath.Join(root, path), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(".gitignore", "*.ignored\n")
	write("ignored.ignored", "skip\n")
	write("remove.txt", "old\n")
	write("part.txt", "base\n")
	if err := b.GitStageAll(ctx, root, status().Version); err != nil {
		t.Fatal(err)
	}
	if err := b.GitUnstageAll(ctx, root, status().Version); err != nil {
		t.Fatal("unstage before first commit", err)
	}
	if f, err := status().find("part.txt", false); err != nil || f.Kind != "?" {
		t.Fatal("new file should be untracked", f, err)
	}
	if err := b.GitStageAll(ctx, root, status().Version); err != nil {
		t.Fatal(err)
	}
	if _, err := b.GitCommit(ctx, root, status().Version, "base"); err != nil {
		t.Fatal(err)
	}
	write("part.txt", "one\n")
	if err := b.GitStage(ctx, root, "part.txt", true, status().Version); err != nil {
		t.Fatal(err)
	}
	write("part.txt", "two\n")
	if err := os.Remove(filepath.Join(root, "remove.txt")); err != nil {
		t.Fatal(err)
	}
	old := status()
	write("-变更 [new].txt", "new\n")
	if err := b.GitStageAll(ctx, root, old.Version); err == nil {
		t.Fatal("accepted stale file list")
	}
	if err := b.GitStageAll(ctx, root, status().Version); err != nil {
		t.Fatal(err)
	}
	s := status()
	if len(s.Files) != 3 {
		t.Fatalf("unexpected file list: %+v", s.Files)
	}
	for name, kind := range map[string]string{"part.txt": "M", "remove.txt": "D", "-变更 [new].txt": "A"} {
		if f, err := s.find(name, true); err != nil || f.Kind != kind {
			t.Fatal(name, f, err)
		}
	}
	if got, err := runGit(ctx, root, "", 1024, "show", ":part.txt"); err != nil || got != "two\n" {
		t.Fatal(got, err)
	}
	if err := b.GitStageAll(ctx, root, s.Version); err == nil {
		t.Fatal("empty batch")
	}
	write("part.txt", "worktree edit\n")
	if err := b.GitUnstageAll(ctx, root, s.Version); err == nil {
		t.Fatal("accepted stale unstage request")
	}
	if err := b.GitUnstageAll(ctx, root, status().Version); err != nil {
		t.Fatal(err)
	}
	s = status()
	if len(s.Files) != 3 {
		t.Fatalf("unexpected changes after unstaging: %+v", s.Files)
	}
	for name, kind := range map[string]string{"part.txt": "M", "remove.txt": "D", "-变更 [new].txt": "?"} {
		if f, err := s.find(name, false); err != nil || f.Kind != kind {
			t.Fatal(name, f, err)
		}
	}
	if got, err := os.ReadFile(filepath.Join(root, "part.txt")); err != nil || string(got) != "worktree edit\n" {
		t.Fatal("lost worktree edit", string(got), err)
	}
	if err := b.GitUnstageAll(ctx, root, s.Version); err == nil {
		t.Fatal("empty unstage batch")
	}
}

func TestGitBlockedChanges(t *testing.T) {
	raw := "u UU N... 100644 100644 100644 100644 a b c conflict.txt\x00? nested/\x001 .M S.M. 160000 160000 160000 a a module\x00"
	s, err := parseGitStatus("root", raw)
	if err != nil || len(s.Files) != 3 {
		t.Fatal(s, err)
	}
	for _, file := range s.Files {
		if file.Blocked == "" {
			t.Fatalf("unsafe bulk staging: %+v", file)
		}
	}
}
