package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMixedRepositories(t *testing.T) {
	p := newSvnFixture(t)
	ctx := t.Context()
	initTestGit(t, p.root)
	child := filepath.Join(p.root, "src")
	git, err := p.GitStatus(ctx, child)
	mustOK(t, err)
	if git.SVN || git.Roots == nil || git.Roots.Git != p.root || git.Roots.SVN != p.root || len(git.Files) != 3 {
		t.Fatalf("default Git status: %+v", git)
	}
	mustOK(t, p.GitStageAll(ctx, p.root, git.Version))
	index, err := runGit(ctx, p.root, "", 1<<20, "ls-files")
	mustOK(t, err)
	if strings.Contains(index, ".svn") || !strings.Contains(index, "src/one.txt") {
		t.Fatal(index)
	}
	git, err = p.RepositoryStatus(ctx, child, "git")
	mustOK(t, err)
	_, err = p.GitCommit(ctx, git.Root, git.Version, "git initial")
	mustOK(t, err)
	p.write(p.root, "src/one.txt", "new\n")
	svn, err := p.RepositoryStatus(ctx, child, "svn")
	mustOK(t, err)
	if !svn.SVN || svn.Roots == nil || len(svn.Files) != 1 || svn.Files[0].Path != "src/one.txt" {
		t.Fatalf("explicit SVN status: %+v", svn)
	}
	diff, err := p.SvnDiff(ctx, svn.Root, svn.Version, "src/one.txt")
	mustOK(t, err)
	if !strings.Contains(diff.Text, "+new") {
		t.Fatal(diff)
	}
	for _, provider := range []string{"git", "svn"} {
		page, err := p.RepoHistory(ctx, p.root, historyQuery{Provider: provider})
		mustOK(t, err)
		if len(page.Entries) != 1 || (page.Entries[0].ID == "1") != (provider == "svn") {
			t.Fatal(page)
		}
		pair := historyRange{Provider: provider, To: page.Entries[0].ID}
		files, err := p.HistoryFiles(ctx, p.root, pair)
		mustOK(t, err)
		if len(files.Files) < 3 || files.Files[0].Path != "src/one.txt" {
			t.Fatal(files)
		}
		patch, err := p.HistoryPatch(ctx, p.root, pair, "src/one.txt", "")
		mustOK(t, err)
		if !strings.Contains(patch.Text, "+base") {
			t.Fatal(patch)
		}
	}
	if _, err := p.RepositoryStatus(ctx, child, "both"); err == nil {
		t.Fatal("invalid provider")
	}
}

func TestMixedNesting(t *testing.T) {
	for _, inner := range []string{".git", ".svn"} {
		root := t.TempDir()
		child := filepath.Join(root, "child")
		mustOK(t, os.Mkdir(child, 0700))
		git, svn := root, child
		if inner == ".git" {
			git, svn = child, root
		}
		mustOK(t, os.WriteFile(filepath.Join(git, ".git"), []byte("gitdir: elsewhere"), 0600))
		mustOK(t, os.Mkdir(filepath.Join(svn, ".svn"), 0700))
		roots := findRepositories(child, false)
		wantSVN := ""
		if inner == ".svn" {
			wantSVN = child
		}
		if roots.Git != git || roots.SVN != svn || roots.PreferSVN != (inner == ".svn") || svnRoot(child) != wantSVN {
			t.Fatal(roots)
		}
	}
}
