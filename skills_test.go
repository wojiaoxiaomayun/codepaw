package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func sampleSkill() resource {
	return resource{ID: uuid.NewString(), Name: "style-check", Kind: "Skill", Text: "核对文档中的术语。\n", Skill: &skillInfo{Description: "检查文档"}}
}
func getSkillFile(t *testing.T, dir, name string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(dir, name))
	mustOK(t, err)
	return data
}

func TestSkillInlineFiles(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := sampleSkill()
	file := "references/docs/intro.txt"
	r.Edits = &skillEdits{Inline: map[string]string{file: "第一版"}}
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	old := r.Skill.Hash
	data, err := b.SkillFileText(r.ID, old, file)
	mustOK(t, err)
	if data != "第一版" || r.Edits != nil {
		t.Fatal("inline file not saved")
	}
	for _, invalid := range []string{"../outside", "SKILL.md", "skill.MD", "scripts/../outside", ".git/config", "scripts/x:y", "SKILL.md."} {
		r.Edits = &skillEdits{Inline: map[string]string{invalid: "change"}}
		if b.SaveResource(r) == nil {
			t.Fatal("accepted invalid file", invalid)
		}
	}
	r.Edits = &skillEdits{Inline: map[string]string{file: "第二版"}}
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	if _, e := b.SkillFileText(r.ID, old, file); e == nil {
		t.Fatal("accepted stale hash")
	}
	if _, e := b.SkillFileText(r.ID, r.Skill.Hash, "../other"); e == nil {
		t.Fatal("accepted unlisted file")
	}
	if data, e := b.SkillFileText(r.ID, r.Skill.Hash, file); e != nil || data != "第二版" {
		t.Fatal(e, data)
	}
	r.Edits = &skillEdits{Remove: []string{file}}
	mustOK(t, b.SaveResource(r))
	if len(latestResource(t, b, r.ID).Skill.Files) != 0 {
		t.Fatal("file not deleted")
	}
}

func TestSkillLifecycle(t *testing.T) {
	b := testBoard(t, t.TempDir())
	src := t.TempDir()
	data := []byte("---\r\nname: import-sample\r\ndescription: >-\r\n  read a sample\r\nmetadata:\r\n  version: '1.0'\r\n---\r\nUse scripts/demo.py\r\n")
	mustOK(t, os.WriteFile(filepath.Join(src, "SKILL.md"), data, 0600))
	mustOK(t, os.Mkdir(filepath.Join(src, "scripts"), 0700))
	mustOK(t, os.WriteFile(filepath.Join(src, "scripts", "demo.py"), []byte("print('sample')"), 0700))
	info, doc, err := inspectSkill(src, "")
	mustOK(t, err)
	if doc.description != "read a sample" || doc.text != "Use scripts/demo.py\n" || len(info.Files) != 1 {
		t.Fatal(doc, info)
	}
	r := sampleSkill()
	r.Name, r.Text, r.Skill, r.Edits = doc.name, doc.text, &info, &skillEdits{Import: b.rememberSkillPick(src)}
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	if r.Edits != nil || r.Skill.Dir != filepath.Join(b.store.dir, "Skills", r.ID) || r.Skill.Hash != info.Hash {
		t.Fatal(r)
	}
	if !bytes.Equal(data, getSkillFile(t, r.Skill.Dir, "SKILL.md")) {
		t.Fatal("import changed original bytes")
	}
	mustOK(t, b.ValidateSkills(map[string]string{r.ID: info.Hash}))
	asset := filepath.Join(t.TempDir(), "模板.bin")
	mustOK(t, os.WriteFile(asset, []byte{0, 255, 1}, 0600))
	r.Name = "renamed"
	r.Skill.Description = "新说明: #test"
	r.Text = "新内容"
	r.Edits = &skillEdits{Add: map[string]string{"assets/模板.bin": b.rememberSkillPick(asset)}}
	mustOK(t, b.SaveResource(r))
	if b.SaveResource(r) == nil || b.DeleteResource(r.ID, r.Revision) == nil {
		t.Fatal("stale edit or delete")
	}
	r = latestResource(t, b, r.ID)
	if len(r.Skill.Files) != 2 || r.Skill.Hash == info.Hash || b.ValidateSkills(map[string]string{r.ID: info.Hash}) == nil {
		t.Fatal(r)
	}
	if !strings.Contains(string(getSkillFile(t, r.Skill.Dir, "SKILL.md")), "version: '1.0'") {
		t.Fatal("lost metadata")
	}
	if !bytes.Equal(data, getSkillFile(t, src, "SKILL.md")) {
		t.Fatal("edited import source")
	}
	exported, err := publishSkill(r, t.TempDir())
	mustOK(t, err)
	if _, e := publishSkill(r, filepath.Dir(exported)); e == nil {
		t.Fatal("overwrote installation")
	}
	installed, doc, err := inspectSkill(exported, "")
	mustOK(t, err)
	if installed.Hash != r.Skill.Hash || doc.name != r.Name || doc.description != r.Skill.Description || doc.text != r.Text {
		t.Fatal(installed, doc)
	}
	if !bytes.Equal([]byte{0, 255, 1}, getSkillFile(t, exported, "assets/模板.bin")) {
		t.Fatal("asset damaged")
	}
	r.Edits = &skillEdits{Remove: []string{"scripts/demo.py"}}
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	if len(r.Skill.Files) != 1 {
		t.Fatal(r.Skill.Files)
	}
	mustOK(t, b.DeleteResource(r.ID, r.Revision))
	if _, e := os.Stat(r.Skill.Dir); !os.IsNotExist(e) {
		t.Fatal(e)
	}
	getSkillFile(t, exported, "scripts/demo.py")
	getSkillFile(t, src, "scripts/demo.py")
}

func TestSkillSafety(t *testing.T) {
	b := testBoard(t, t.TempDir())
	for _, invalid := range []string{"no frontmatter", "---\nname: a\n---\ntest", "---\nname: a\nname: b\ndescription: ok\n---\ntext", "---\nname: a\ndescription: ok\n---\n"} {
		if _, e := readSkillDocument([]byte(invalid)); e == nil {
			t.Fatal("accepted invalid skill")
		}
	}
	r := sampleSkill()
	testInvalid := func(r resource) {
		t.Helper()
		if b.SaveResource(r) == nil {
			t.Fatal("unsafe skill", r)
		}
	}
	bad := r
	bad.ID = "../outside"
	testInvalid(bad)
	bad = r
	bad.Name = "a/../b"
	testInvalid(bad)
	bad = r
	bad.Edits = &skillEdits{Import: "fake"}
	testInvalid(bad)
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	outside := filepath.Join(b.store.dir, "Skills", "outside")
	mustOK(t, os.WriteFile(outside, []byte("safe"), 0600))
	bad = r
	bad.Edits = &skillEdits{Remove: []string{"../outside"}}
	testInvalid(bad)
	bad = r
	bad.Edits = &skillEdits{Add: map[string]string{"scripts/../../outside": b.rememberSkillPick(outside)}}
	testInvalid(bad)
	bad = r
	bad.Edits = &skillEdits{Add: map[string]string{"scripts/outside": "fake"}}
	testInvalid(bad)
	testInvalid(resource{ID: "doc", Name: "普通资料", Skill: r.Skill})
	mustOK(t, b.SaveResource(resource{ID: "doc", Name: "普通资料", Refs: []string{r.ID}}))
	if string(getSkillFile(t, b.store.dir, "Skills/outside")) != "safe" {
		t.Fatal("wrote outside")
	}
	mustOK(t, checkSkill(r))
	if e := os.Symlink(outside, filepath.Join(r.Skill.Dir, "link")); e == nil && checkSkill(r) == nil {
		t.Fatal("accepted symlink")
	}
}

func TestSkillGlobalCopy(t *testing.T) {
	b := testBoard(t, t.TempDir())
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	r := sampleSkill()
	r.Name = "文档检查"
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	if _, err := os.Stat(filepath.Join(home, "skills")); !os.IsNotExist(err) {
		t.Fatal("unexpected automatic installation")
	}
	path, err := b.PublishSkill(t.Context(), r.ID, r.Revision, "global")
	mustOK(t, err)
	if path != filepath.Join(home, "skills", r.Name) {
		t.Fatal(path)
	}
	initial := getSkillFile(t, path, "SKILL.md")
	r.Text = "更新正文"
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	if _, err = b.PublishSkill(t.Context(), r.ID, r.Revision, "global"); err == nil {
		t.Fatal("installation overwrote existing directory")
	}
	mustOK(t, b.DeleteResource(r.ID, r.Revision))
	if !bytes.Equal(initial, getSkillFile(t, path, "SKILL.md")) {
		t.Fatal("library edits leaked to installed copy")
	}
}

func TestSkillRollback(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := sampleSkill()
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	dir := r.Skill.Dir
	local := filepath.Join(dir, "notes.txt")
	mustOK(t, os.WriteFile(local, []byte("unsaved"), 0600))
	if err := b.DeleteResource(r.ID, r.Revision); !errors.Is(err, errSkillChanged) {
		t.Fatal("delete did not protect external change", err)
	}
	if string(getSkillFile(t, dir, "notes.txt")) != "unsaved" || latestResource(t, b, r.ID).Revision != r.Revision {
		t.Fatal("failed delete did not restore previous files and row")
	}
	mustOK(t, os.Remove(local))
	stage, err := os.MkdirTemp(filepath.Dir(dir), ".test-")
	mustOK(t, err)
	swap := skillSwap{dest: dir, stage: stage, expected: r.Skill.Hash}
	mustOK(t, swap.apply())
	if !errors.Is(swap.finish(errConflict), errConflict) {
		t.Fatal("lost commit error")
	}
	mustOK(t, checkSkill(r))
}

func TestSkillTaskAndTodo(t *testing.T) {
	b := testBoard(t, t.TempDir())
	mustOK(t, b.SetTimeZone("UTC", ""))
	r := sampleSkill()
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	card, _ := json.Marshal(object{"id": "todo", "title": "检查", "revision": "1", "resourceIds": []string{r.ID}})
	mustOK(t, b.SaveTodo(string(card), "", true))
	if b.DeleteResource(r.ID, r.Revision) == nil {
		t.Fatal("deleted todo dependency")
	}
	mustOK(t, b.DeleteTodo("todo", "1"))
	task := testTask(t, b)
	task.Refs = []string{r.ID}
	task.Plan = schedule{Kind: "daily", Time: "08:00"}
	mustOK(t, b.SaveTask(task, "检查文档", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	r.Favorite = true
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	id, err := b.QueueTask(task.ID, "")
	mustOK(t, err)
	claim, err := b.ClaimTask(t.Context(), id, task.Revision)
	mustOK(t, err)
	if len(claim.Resources) != 1 || claim.Resources[0].Skill.Dir != r.Skill.Dir || claim.Resources[0].Text != r.Text {
		t.Fatal(claim)
	}
	_, err = b.RecordTask(id, runProgress{Status: "done"})
	mustOK(t, err)
	if b.DeleteResource(r.ID, r.Revision) == nil {
		t.Fatal("deleted task dependency")
	}
	mustOK(t, os.WriteFile(filepath.Join(r.Skill.Dir, "added.txt"), []byte("test"), 0600))
	if b.ValidateSkills(map[string]string{r.ID: r.Skill.Hash}) == nil {
		t.Fatal("external changes not detected")
	}
	id, err = b.QueueTask(task.ID, "")
	mustOK(t, err)
	if _, e := b.ClaimTask(t.Context(), id, task.Revision); !errors.Is(e, errConfirmTask) {
		t.Fatal(e)
	}
	paused, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	if !paused.Plan.Paused || paused.Next != 0 {
		t.Fatal("schedule not paused")
	}
	reload, err := b.ReadSkill(t.Context(), r.ID)
	mustOK(t, err)
	r.Skill, r.Edits = reload.Skill, reload.Edits
	mustOK(t, b.SaveResource(r))
	_, approval, err := taskInputs(b.store.db, paused)
	mustOK(t, err)
	if approval == task.Approval {
		t.Fatal("changes did not invalidate task approval")
	}
}
