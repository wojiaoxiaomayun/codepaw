package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type gitPair struct {
	*testing.T
	*Board
	local, peer, remote string
}

func (p gitPair) git(dir string, args ...string) string {
	p.Helper()
	out, err := runGit(p.Context(), dir, "", 1<<20, args...)
	if err != nil {
		p.Fatal(args, err)
	}
	return strings.TrimSpace(out)
}
func (p gitPair) write(dir, name, content string) {
	p.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0600); err != nil {
		p.Fatal(err)
	}
}
func (p gitPair) status() gitStatus {
	p.Helper()
	s, err := p.GitStatus(p.Context(), p.local)
	if err != nil {
		p.Fatal(err)
	}
	return s
}
func (p gitPair) publish(name, content string) {
	p.Helper()
	p.write(p.peer, name, content)
	p.git(p.peer, "add", "--", name)
	p.git(p.peer, "commit", "-qm", "remote")
	p.git(p.peer, "push", "-q", "team", "HEAD:refs/heads/release/test")
}
func newGitPair(t *testing.T) gitPair {
	t.Helper()
	p := gitPair{t, new(Board), newGitFixture(t), newGitFixture(t), t.TempDir()}
	p.git(p.remote, "init", "--bare", "-q")
	for _, dir := range []string{p.local, p.peer} {
		p.git(dir, "remote", "add", "team", p.remote)
	}
	p.publish("part.txt", "original\n")
	p.git(p.local, "fetch", "-q", "team")
	p.git(p.local, "checkout", "-B", "topic", "--track", "team/release/test")
	return p
}
func (p gitPair) sync(mode string) gitSyncResult {
	p.Helper()
	r, err := p.GitSync(p.Context(), p.local, p.status().Version, mode, "test")
	if err != nil || r.Problem != "" {
		p.Fatal(mode, r, err)
	}
	return r
}
func (p gitPair) conflict() (gitStatus, gitConflict) {
	p.Helper()
	s := p.status()
	if s.Operation != "MERGE_HEAD" {
		p.Fatal(s)
	}
	c, err := p.GitConflict(p.Context(), p.local, s.Version, "part.txt")
	if err != nil {
		p.Fatal(err)
	}
	return s, c
}
func TestGitSyncRemote(t *testing.T) {
	p := newGitPair(t)
	s := p.status()
	if s.Upstream != "team/release/test" || s.Behind != 0 {
		t.Fatal(s)
	}
	p.publish("new.txt", "remote\n")
	counts, err := p.GitCheckRemote(t.Context(), p.local, s.Branch, s.Upstream)
	if err != nil || counts.Behind != 1 || counts.Ahead != 0 {
		t.Fatal(counts, err)
	}
	if s.Version != p.status().Version {
		t.Fatal("fetch invalidated local state")
	}
	if _, err := os.Stat(filepath.Join(p.local, "new.txt")); !os.IsNotExist(err) {
		t.Fatal("fetch changed worktree")
	}
	r := p.sync("sync")
	if !r.Merged || r.Pushed || p.status().Behind != 0 {
		t.Fatal(r)
	}
	p.write(p.local, "part.txt", "staged\n")
	p.git(p.local, "add", "--", "part.txt")
	p.write(p.local, "part.txt", "more local edits\n")
	p.publish("new.txt", "remote b\n")
	if _, err := p.GitSync(t.Context(), p.local, p.status().Version, "commitPush", "test"); err == nil {
		t.Fatal("push with unseen remote changes")
	}
	r = p.sync("commitUpdate")
	if r.Commit == "" || !r.Merged || r.Pushed || r.Conflict {
		t.Fatal(r)
	}
	s = p.status()
	if s.Ahead != 2 || s.Behind != 0 || len(s.Files) != 1 || s.Files[0].Staged {
		t.Fatal(s)
	}
	if p.git(p.local, "show", "HEAD:part.txt") != "staged" || p.git(p.local, "show", "HEAD:new.txt") != "remote b" {
		t.Fatal("wrong merge result")
	}
	if data, err := os.ReadFile(filepath.Join(p.local, "part.txt")); err != nil || string(data) != "more local edits\n" {
		t.Fatal("unstaged edits lost", err)
	}
	if r = p.sync("sync"); !r.Pushed || r.Merged || p.status().Ahead != 0 {
		t.Fatal(r)
	}
	if p.git(p.remote, "show", "release/test:part.txt") != "staged" {
		t.Fatal("wrong push")
	}
}
func TestGitSyncConflict(t *testing.T) {
	p := newGitPair(t)
	p.publish("part.txt", "remote\n")
	p.write(p.local, "part.txt", "ours\n")
	p.git(p.local, "add", "part.txt")
	if r := p.sync("commitSync"); r.Commit == "" || !r.Conflict || r.Pushed {
		t.Fatal(r)
	}
	s, c := p.conflict()
	if !strings.Contains(c.Text, "<<<<<<<") || !strings.Contains(c.Text, "remote") || c.OursDeleted || c.TheirsDeleted {
		t.Fatal(c)
	}
	if err := p.GitMerge(t.Context(), p.local, s.Version, "finish", ""); err == nil {
		t.Fatal("unresolved merge")
	}
	resolve := func(mode, text string) error {
		return p.GitResolve(t.Context(), p.local, s.Version, "part.txt", c.Stamp, mode, text)
	}
	if err := resolve("result", c.Text); err == nil {
		t.Fatal("saved conflict markers")
	}
	p.write(p.local, "part.txt", "external\n")
	if err := resolve("ours", ""); err == nil {
		t.Fatal("external edits overwritten")
	}
	s, c = p.conflict()
	if err := resolve("result", "ours\nremote\n"); err != nil {
		t.Fatal(err)
	}
	if err := p.GitMerge(t.Context(), p.local, p.status().Version, "finish", ""); err != nil {
		t.Fatal(err)
	}
	if p.status().Operation != "" || p.git(p.local, "show", "HEAD:part.txt") != "ours\nremote" {
		t.Fatal("lost resolution")
	}
	if p.git(p.remote, "show", "release/test:part.txt") != "remote" {
		t.Fatal("pushed implicitly")
	}
}
func TestGitSyncAbortAndResolve(t *testing.T) {
	p := newGitPair(t)
	p.publish("part.txt", "remote\n")
	p.write(p.local, "part.txt", "ours\n")
	p.git(p.local, "add", "part.txt")
	if !p.sync("commitUpdate").Conflict {
		t.Fatal("missing conflict")
	}
	s, _ := p.conflict()
	if err := p.GitMerge(t.Context(), p.local, s.Version, "abort", ""); err != nil {
		t.Fatal(err)
	}
	if p.git(p.local, "show", "HEAD:part.txt") != "ours" || len(p.status().Files) > 0 {
		t.Fatal("lost local commit")
	}
	if !p.sync("pull").Conflict {
		t.Fatal("expected conflict again")
	}
	s, c := p.conflict()
	if err := p.GitResolve(t.Context(), p.local, s.Version, "part.txt", c.Stamp, "ours", ""); err != nil {
		t.Fatal(err)
	}
	if len(p.status().Files) != 0 {
		t.Fatal("ours should leave no changes")
	}
	if err := p.GitMerge(t.Context(), p.local, p.status().Version, "finish", "merge"); err != nil {
		t.Fatal(err)
	}
	if p.status().Operation != "" || p.status().Behind != 0 {
		t.Fatal("merge unfinished")
	}
}
func TestGitSyncDeleteConflict(t *testing.T) {
	p := newGitPair(t)
	p.git(p.peer, "rm", "part.txt")
	p.publish("new.txt", "added\n")
	p.write(p.local, "part.txt", "changed\n")
	p.git(p.local, "add", "part.txt")
	if !p.sync("commitUpdate").Conflict {
		t.Fatal("expected conflict")
	}
	s, c := p.conflict()
	if !c.TheirsDeleted || c.OursDeleted {
		t.Fatal(c)
	}
	if err := p.GitResolve(t.Context(), p.local, s.Version, "part.txt", c.Stamp, "theirs", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(p.local, "part.txt")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}

func TestGitSyncProtectUnstaged(t *testing.T) {
	p := newGitPair(t)
	p.publish("part.txt", "remote\n")
	p.write(p.local, "part.txt", "not staged\n")
	p.write(p.local, "local.txt", "selected\n")
	p.git(p.local, "add", "local.txt")
	s := p.status()
	if _, err := p.GitSync(t.Context(), p.local, s.Version, "sync", ""); err == nil {
		t.Fatal("merge would include staged content")
	}
	r, err := p.GitSync(t.Context(), p.local, s.Version, "commitSync", "selected change")
	if err != nil || r.Commit == "" || r.Problem == "" || r.Pushed || r.Merged {
		t.Fatal(r, err)
	}
	if p.git(p.local, "show", "HEAD:local.txt") != "selected" || p.git(p.local, "show", "HEAD:part.txt") != "original" {
		t.Fatal("wrong commit scope")
	}
	if data, err := os.ReadFile(filepath.Join(p.local, "part.txt")); err != nil || string(data) != "not staged\n" {
		t.Fatal("overwrote unstaged file", err)
	}
	if p.git(p.remote, "show", "release/test:part.txt") != "remote" {
		t.Fatal("unexpected push")
	}
}

func TestGitSyncBinary(t *testing.T) {
	p := newGitPair(t)
	p.publish("part.txt", "new\x00remote")
	p.write(p.local, "part.txt", "new\x00local")
	p.git(p.local, "add", "part.txt")
	if !p.sync("commitSync").Conflict {
		t.Fatal("missing binary conflict")
	}
	s, c := p.conflict()
	if c.Note == "" || c.Text != "" {
		t.Fatal("binary content leaked into editor")
	}
	if err := p.GitResolve(t.Context(), p.local, s.Version, "part.txt", c.Stamp, "theirs", ""); err != nil {
		t.Fatal(err)
	}
	if got := p.git(p.local, "show", ":part.txt"); got != "new\x00remote" {
		t.Fatal("wrong file staged", got)
	}
}

func TestGitSyncPush(t *testing.T) {
	p := newGitPair(t)
	p.write(p.local, "local.txt", "selected\n")
	p.git(p.local, "add", "local.txt")
	if r := p.sync("commitPush"); r.Commit == "" || !r.Pushed || r.Merged {
		t.Fatal(r)
	}
	if p.git(p.remote, "show", "release/test:local.txt") != "selected" {
		t.Fatal("wrong push target")
	}
	p.git(p.local, "remote", "set-url", "team", filepath.Join(p.local, "no-such-repo"))
	p.write(p.local, "local.txt", "unsent\n")
	p.git(p.local, "add", "local.txt")
	s := p.status()
	if _, err := p.GitSync(t.Context(), p.local, s.Version, "commitUpdate", "offline"); err == nil {
		t.Fatal("missing connection error")
	}
	if p.status().Version != s.Version {
		t.Fatal("failed fetch changed local state")
	}
}
