package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestGitIgnoreLevels(t *testing.T) {
	base := newGitFixture(t)
	b := new(Board)
	ctx := t.Context()
	write := func(path, text string) {
		mustOK(t, os.MkdirAll(filepath.Join(base, filepath.Dir(path)), 0755))
		mustOK(t, os.WriteFile(filepath.Join(base, path), []byte(text), 0644))
	}
	read := func(path string) string {
		data, err := os.ReadFile(filepath.Join(base, path))
		mustOK(t, err)
		return string(data)
	}
	status := func() gitStatus {
		s, err := b.GitStatus(ctx, base)
		mustOK(t, err)
		return s
	}
	const file = "src/app/temp/[x] 日志.log"
	const other = "src/app/temp/x 日志.log"
	write("src/.gitignore", "\uFEFF# one\r\n# two")
	write(file, "keep")
	write(other, "keep too")
	write("other/temp/sample", "not ignored")
	s := status()
	for _, pair := range [][2]string{{file, "../"}, {file, "other/"}, {"src/", "src/"}, {"src/../", ""}, {"other/", "src/"}, {"missing", ""}, {"/", ""}, {"a\nb", ""}} {
		if _, err := ignorePattern(s, pair[0], pair[1]); err == nil {
			t.Fatalf("accepted %q", pair)
		}
	}
	ok, err := b.GitIgnore(ctx, base, s.Version, file, "src/")
	mustOK(t, err)
	if !ok || read("src/.gitignore") != "\uFEFF# one\r\n# two\r\n/app/temp/\\[x\\] 日志.log\r\n" || read(file) != "keep" {
		t.Fatal("literal rule or existing contents changed")
	}
	next := status()
	if _, err := next.find(file, false); err == nil {
		t.Fatal("file still visible")
	}
	_, err = next.find(other, false)
	mustOK(t, err)
	if _, err := b.GitIgnore(ctx, base, s.Version, "src/app/temp/", ""); err == nil {
		t.Fatal("accepted stale state")
	}
	ok, err = b.GitIgnore(ctx, base, next.Version, "src/app/temp/", "")
	mustOK(t, err)
	if !ok || read(".gitignore") != "/src/app/temp/\n" || read(other) != "keep too" {
		t.Fatal("wrong directory scope")
	}
	next = status()
	_, err = next.find("other/temp/sample", false)
	mustOK(t, err)
	if _, err = next.find(other, false); err == nil {
		t.Fatal("directory still visible")
	}
}

func TestGitIgnoreTracked(t *testing.T) {
	base := newGitFixture(t)
	b := new(Board)
	ctx := t.Context()
	mustOK(t, os.WriteFile(filepath.Join(base, "tracked"), []byte("content"), 0644))
	_, err := runGit(ctx, base, "", 4096, "add", "--", "tracked")
	mustOK(t, err)
	for i := range 2 {
		s, err := b.GitStatus(ctx, base)
		mustOK(t, err)
		_, err = s.find("tracked", true)
		mustOK(t, err)
		changed, err := b.GitIgnore(ctx, base, s.Version, "tracked", "")
		mustOK(t, err)
		if changed != (i == 0) {
			t.Fatal("duplicate rule")
		}
	}
	data, err := os.ReadFile(filepath.Join(base, ".gitignore"))
	mustOK(t, err)
	if strings.Count(string(data), "/tracked\n") != 1 {
		t.Fatal("incorrect rule")
	}
}

func TestGitIgnoreRefusesLink(t *testing.T) {
	base := newGitFixture(t)
	path := filepath.Join(t.TempDir(), "protected")
	mustOK(t, os.WriteFile(path, []byte("untouched"), 0600))
	if err := os.Symlink(path, filepath.Join(base, ".gitignore")); err != nil {
		t.Skip(err)
	}
	mustOK(t, os.WriteFile(filepath.Join(base, "sample"), nil, 0644))
	b := new(Board)
	s, err := b.GitStatus(t.Context(), base)
	mustOK(t, err)
	if _, err = b.GitIgnore(t.Context(), base, s.Version, "sample", ""); err == nil {
		t.Fatal("wrote through a symlink")
	}
	raw, err := os.ReadFile(path)
	mustOK(t, err)
	if string(raw) != "untouched" {
		t.Fatal("outside file modified")
	}
}
