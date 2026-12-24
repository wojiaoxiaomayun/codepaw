package main

import (
	"archive/zip"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func makeSkillZip(t *testing.T, names ...string) string {
	t.Helper()
	f, err := os.CreateTemp(t.TempDir(), "skills-*.zip")
	mustOK(t, err)
	z := zip.NewWriter(f)
	for _, name := range names {
		h := &zip.FileHeader{Name: name}
		if name == "link" {
			h.SetMode(os.ModeSymlink | 0777)
		}
		w, err := z.CreateHeader(h)
		mustOK(t, err)
		_, err = w.Write([]byte("---\nname: zip-example\ndescription: Example\n---\nReview the notes.\n"))
		mustOK(t, err)
	}
	mustOK(t, z.Close())
	mustOK(t, f.Close())
	return f.Name()
}

func TestSkillZipImport(t *testing.T) {
	b := testBoard(t, t.TempDir())
	project, home := t.TempDir(), t.TempDir()
	t.Chdir(project)
	t.Setenv("CODEX_HOME", home)
	dir := t.TempDir()
	archive := makeSkillZip(t, "repo/a/SKILL.md", "repo/a/references/intro.txt", "repo/b/SKILL.md")
	mustOK(t, extractSkillZip(t.Context(), archive, dir))
	candidates, dirs, err := discoverSkills(t.Context(), dir)
	mustOK(t, err)
	if len(candidates) != 2 || candidates[0].Path != "repo/a" {
		t.Fatal(candidates)
	}
	r, err := b.readSkillFolder(dirs[0])
	mustOK(t, err)
	r.ID = uuid.NewString()
	mustOK(t, b.SaveResource(*r))
	stored := latestResource(t, b, r.ID)
	if stored.Skill.Dir != filepath.Join(b.store.dir, "Skills", r.ID) {
		t.Fatal("unexpected library location", stored.Skill.Dir)
	}
	_, err = os.Stat(filepath.Join(stored.Skill.Dir, "references", "intro.txt"))
	mustOK(t, err)
	for _, path := range []string{filepath.Join(project, ".agents"), filepath.Join(home, "skills")} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("import touched %s: %v", path, err)
		}
	}
}

func TestSkillArchiveValidation(t *testing.T) {
	for _, name := range []string{"../outside", "/absolute", "bundle/../../outside", "folder\\escape", "C:/drive", "file:stream", "link", "a./file", "SKILL.md"} {
		if err := extractSkillZip(t.Context(), makeSkillZip(t, "SKILL.md", name), t.TempDir()); err == nil {
			t.Fatalf("allowed %q", name)
		}
	}
	for _, file := range []string{"readme.md", "SKILL.md"} {
		dir := t.TempDir()
		mustOK(t, os.WriteFile(filepath.Join(dir, file), []byte("invalid"), 0600))
		if _, _, err := discoverSkills(t.Context(), dir); err == nil {
			t.Fatal("accepted invalid skill")
		}
	}
	for _, p := range [][2]string{{"--global", ""}, {"foo/repo --all", ""}, {"owner/repo", "--yes"}, {"owner/repo", "*"}, {"team/repo", "x&dir"}, {"../dir", ""}} {
		if _, e := npxSkills(t.Context(), t.TempDir(), p[0], p[1]); e == nil {
			t.Fatal("unsafe arguments", p)
		}
	}
}

func TestSkillRemoteImport(t *testing.T) {
	if os.Getenv("CODEPAW_TEST_SKILL_IMPORT") != "1" {
		t.Skip("requires npx and access to skills.sh and GitHub")
	}
	b := testBoard(t, t.TempDir())
	matches, err := b.SearchSkills(t.Context(), "find-skills")
	mustOK(t, err)
	found := false
	for _, m := range matches {
		if m.Source == "vercel-labs/skills" && m.ID == "find-skills" {
			found = true
		}
	}
	if !found {
		t.Fatal("search did not find expected source")
	}
	id := uuid.NewString()
	defer b.ReleaseSkillImport(id)
	items, err := b.PrepareSkillImport(t.Context(), id, "remote", "vercel-labs/skills", "find-skills")
	mustOK(t, err)
	if len(items) != 1 || items[0].Name != "find-skills" {
		t.Fatal(items)
	}
	r, err := b.ReadImportedSkill(id, 0)
	mustOK(t, err)
	if !strings.Contains(r.Skill.Dir, filepath.Join(".agents", "skills")) {
		t.Fatal(r.Skill.Dir)
	}
	r.ID = uuid.NewString()
	mustOK(t, b.SaveResource(*r))
	b.ReleaseSkillImport(id)
	if _, err = os.Stat(r.Skill.Dir); !os.IsNotExist(err) {
		t.Fatal("staging directory left behind")
	}
	mustOK(t, checkSkill(latestResource(t, b, r.ID)))
}
