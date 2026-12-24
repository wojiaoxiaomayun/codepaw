package main

import (
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

type svnFixture struct {
	*testing.T
	Board
	root, other string
}

func newSvnFixture(t *testing.T) *svnFixture {
	t.Helper()
	svn, err := findSvnPath()
	if err != nil {
		t.Skip(err)
	}
	admin := filepath.Join(filepath.Dir(svn), "svnadmin"+filepath.Ext(svn))
	if _, err = os.Stat(admin); err != nil {
		t.Skip(err)
	}
	base := t.TempDir()
	repo := filepath.Join(base, "repo")
	if out, err := exec.CommandContext(t.Context(), admin, "create", repo).CombinedOutput(); err != nil {
		t.Fatalf("%s: %v", out, err)
	}
	u := url.URL{Scheme: "file", Path: "/" + strings.TrimPrefix(filepath.ToSlash(repo), "/")}
	p := &svnFixture{T: t, root: filepath.Join(base, "工作 副本"), other: filepath.Join(base, "other")}
	p.run(base, "checkout", u.String(), p.root)
	mustOK(t, os.Mkdir(filepath.Join(p.root, "src"), 0700))
	for _, path := range []string{"src/one.txt", "src/two.txt", "src/three.txt"} {
		p.write(p.root, path, "base\n")
	}
	p.run(p.root, "add", "src")
	p.run(p.root, "propset", "svn:ignore", "*.cache", "src")
	p.run(p.root, "commit", "-m", "initial")
	p.run(p.root, "update")
	p.run(base, "checkout", u.String(), p.other)
	return p
}
func (p *svnFixture) run(dir string, args ...string) string {
	p.Helper()
	out, err := runSvn(p.Context(), dir, "", 1<<20, args...)
	if err != nil {
		p.Fatalf("%s: %s", args, err)
	}
	return out
}
func (p *svnFixture) write(dir, path, text string) {
	p.Helper()
	mustOK(p.T, os.WriteFile(filepath.Join(dir, path), []byte(text), 0600))
}
func (p *svnFixture) status() gitStatus {
	p.Helper()
	s, err := p.GitStatus(p.Context(), filepath.Join(p.root, "src"))
	mustOK(p.T, err)
	if !s.SVN || s.Root != p.root || !strings.HasPrefix(s.Branch, "SVN r") {
		p.Fatalf("wrong checkout: %+v", s)
	}
	return s
}
func (p *svnFixture) commit(paths ...string) {
	p.Helper()
	s := p.status()
	ctx := p.Context()
	stamp, err := p.SvnStamp(ctx, p.root, s.Version, paths, false)
	mustOK(p.T, err)
	mustOK(p.T, p.SvnCommit(ctx, p.root, s.Version, paths, stamp, "修改说明"))
}
func TestSvnSelectedCommit(t *testing.T) {
	p := newSvnFixture(t)
	ctx := t.Context()
	if len(p.status().Files) != 0 {
		t.Fatal("dirty checkout")
	}
	branches, err := p.GitBranches(ctx, p.root)
	mustOK(t, err)
	if branches.Root != "" {
		t.Fatal("SVN offered Git branches")
	}
	p.write(p.root, "src/one.txt", "修改\n")
	p.write(p.root, "src/two.txt", "private\n")
	newName := "src/-新 文件@2.txt"
	p.write(p.root, newName, "hello\n")
	mustOK(t, os.Remove(filepath.Join(p.root, "src/three.txt")))
	s := p.status()
	counts, err := p.GitPending(ctx, filepath.Join(p.root, "src"))
	mustOK(t, err)
	if !counts.SVN || counts.Total != 4 {
		t.Fatalf("counts: %+v", counts)
	}
	for _, name := range []string{newName, "src/one.txt", "src/three.txt"} {
		patch, err := p.SvnDiff(ctx, p.root, s.Version, name)
		mustOK(t, err)
		if !strings.Contains(patch.Text, "@@") {
			t.Fatalf("%s: %+v", name, patch)
		}
	}
	if _, err = p.SvnStamp(ctx, p.root, s.Version, []string{"../bad"}, false); err == nil {
		t.Fatal("accepted invalid path")
	}
	files, err := svnSelection(s, []string{"src/one.txt"}, false)
	mustOK(t, err)
	prompt, _, err := gitDraftInput(ctx, gitStatus{Root: p.root, Files: files, SVN: true})
	mustOK(t, err)
	if !strings.Contains(prompt, "修改") || strings.Contains(prompt, "private") || !strings.Contains(prompt, "SVN") {
		t.Fatal(prompt)
	}
	p.commit(newName, "src/one.txt", "src/three.txt")
	p.run(p.other, "update")
	if text := p.run(p.other, "cat", "src/two.txt"); text != "base\n" {
		t.Fatal(text)
	}
	if _, err = os.Stat(filepath.Join(p.other, "src/three.txt")); !os.IsNotExist(err) {
		t.Fatal("missing deletion")
	}
	if f, err := os.ReadFile(filepath.Join(p.other, newName)); err != nil || string(f) != "hello\n" {
		t.Fatalf("%s %v", f, err)
	}
	if files := p.status().Files; len(files) != 1 || files[0].Path != "src/two.txt" {
		t.Fatalf("%+v", files)
	}
}

func TestSvnDirectoriesIgnoreAndDiscard(t *testing.T) {
	p := newSvnFixture(t)
	ctx := t.Context()
	p.write(p.root, "src/one.txt", "changed\n")
	name := "src/test[1].txt"
	p.write(p.root, name, "ignored")
	p.write(p.root, "src/test1.txt", "keep")
	mustOK(t, p.SvnIgnore(ctx, p.root, p.status().Version, name))
	s := p.status()
	if f, err := s.find("src", false); err != nil || f.Kind != "P" {
		t.Fatalf("property change %+v", s.Files)
	}
	if _, err := s.find(name, false); err == nil {
		t.Fatalf("not ignored: %+v", s.Files)
	}
	if _, err := s.find("src/test1.txt", false); err != nil {
		t.Fatal("ignored too many")
	}
	if !strings.Contains(p.run(p.root, "propget", "svn:ignore", "src"), "*.cache") {
		t.Fatal("lost existing ignore")
	}
	p.commit("src")
	if got := p.run(p.other, "cat", "-r", "HEAD", "src/one.txt"); got != "base\n" {
		t.Fatal("recursive commit")
	}
	mustOK(t, os.Mkdir(filepath.Join(p.root, "new"), 0700))
	p.write(p.root, "new/a", "a\n")
	p.write(p.root, "new/b", "b\n")
	mustOK(t, p.SvnAddDirectory(ctx, p.root, p.status().Version, "new"))
	if _, err := svnSelection(p.status(), []string{"new/a"}, false); err == nil {
		t.Fatal("missing new parent")
	}
	p.commit("new", "new/a")
	if _, err := p.status().find("new/b", false); err != nil {
		t.Fatal("unselected sibling included")
	}
	paths := []string{"src/one.txt"}
	s = p.status()
	stamp, err := p.SvnStamp(ctx, p.root, s.Version, paths, true)
	mustOK(t, err)
	p.write(p.root, paths[0], "changed again\n")
	if p.SvnDiscard(ctx, p.root, s.Version, paths, stamp) == nil {
		t.Fatal("stale discard")
	}
	s = p.status()
	stamp, err = p.SvnStamp(ctx, p.root, s.Version, paths, true)
	mustOK(t, err)
	mustOK(t, p.SvnDiscard(ctx, p.root, s.Version, paths, stamp))
	if _, err := p.status().find(paths[0], false); err == nil {
		t.Fatal("discard failed")
	}
}

func TestSvnConflicts(t *testing.T) {
	p := newSvnFixture(t)
	ctx := t.Context()
	path := "src/one.txt"
	p.write(p.root, path, "local\n")
	p.write(p.root, "src/two.txt", "local\n")
	p.write(p.other, path, "remote\n")
	p.run(p.other, "delete", "src/two.txt")
	p.run(p.other, "commit", "-m", "remote")
	s := p.status()
	paths := []string{path}
	stamp, err := p.SvnStamp(ctx, p.root, s.Version, paths, false)
	mustOK(t, err)
	if err = p.SvnCommit(ctx, p.root, s.Version, paths, stamp, "outdated"); err == nil || !strings.Contains(err.Error(), "更新") {
		t.Fatalf("outdated: %v", err)
	}
	count, err := p.SvnUpdate(ctx, p.root, s.Version)
	mustOK(t, err)
	s = p.status()
	if count != 2 || len(s.Files) != 2 {
		t.Fatalf("conflicts %d %+v", count, s.Files)
	}
	if _, err := p.SvnConflict(ctx, p.root, s.Version, "src/two.txt"); err == nil {
		t.Fatal("tree conflict is not text")
	}
	c, err := p.SvnConflict(ctx, p.root, s.Version, path)
	mustOK(t, err)
	if !strings.Contains(c.Text, "<<<<<<<") {
		t.Fatal(c.Text)
	}
	if p.SvnResolve(ctx, p.root, s.Version, path, c.Stamp, "result", c.Text) == nil {
		t.Fatal("saved markers")
	}
	mustOK(t, p.SvnResolve(ctx, p.root, s.Version, path, c.Stamp, "result", "merged\n"))
	if f, err := p.status().find(path, false); err != nil || f.Kind != "M" {
		t.Fatal(f, err)
	}
}

func TestSvnDetection(t *testing.T) {
	root := t.TempDir()
	mustOK(t, os.Mkdir(filepath.Join(root, ".svn"), 0700))
	child := filepath.Join(root, "git")
	mustOK(t, os.Mkdir(child, 0700))
	if svnRoot(child) != root {
		t.Fatal("not discovered")
	}
	mustOK(t, os.WriteFile(filepath.Join(child, ".git"), []byte("gitdir: other"), 0600))
	if svnRoot(child) != "" {
		t.Fatal("nested worktree lost priority")
	}
}

func TestSvnNewDirectoryAndProperties(t *testing.T) {
	p := newSvnFixture(t)
	ctx := t.Context()
	paths := []string{"new"}
	mustOK(t, os.Mkdir(filepath.Join(p.root, "new"), 0700))
	p.write(p.root, "new/keep.txt", "local")
	mustOK(t, p.SvnAddDirectory(ctx, p.root, p.status().Version, "new"))
	s := p.status()
	stamp, err := p.SvnStamp(ctx, p.root, s.Version, paths, true)
	mustOK(t, err)
	mustOK(t, p.SvnDiscard(ctx, p.root, s.Version, paths, stamp))
	if data, err := os.ReadFile(filepath.Join(p.root, "new/keep.txt")); err != nil || string(data) != "local" {
		t.Fatal("revert affected children")
	}
	p.write(p.root, "忽略@文件.txt", "keep")
	mustOK(t, p.SvnIgnore(ctx, p.root, p.status().Version, "忽略@文件.txt"))
	s = p.status()
	if _, err := s.find("忽略@文件.txt", false); err == nil {
		t.Fatal("unicode ignore failed")
	}
	if f, err := s.find(".", false); err != nil || f.Kind != "P" {
		t.Fatal("missing root property", s.Files)
	}
	path := "src/one.txt"
	p.run(p.root, "propset", "custom", "my-value", path)
	p.write(p.root, path, "my text\n")
	s = p.status()
	patch, err := p.SvnDiff(ctx, p.root, s.Version, path)
	mustOK(t, err)
	if !strings.Contains(patch.Properties, "my-value") || !strings.Contains(patch.Text, "my text") {
		t.Fatalf("mixed change: %+v", patch)
	}
	p.commit(".")
	if _, err := p.status().find(path, false); err != nil {
		t.Fatal("root properties committed the text change")
	}
}
