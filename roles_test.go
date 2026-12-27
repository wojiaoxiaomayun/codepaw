package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func atlasRole() role {
	return role{ID: "atlas", Name: "Atlas", Summary: "设计后台", Avatar: "✦",
		Description: []rolePart{{Text: "从 "}, {GroupID: "styles"}, {Text: " 挑选，重点阅读 "}, {ResourceID: "a"}, {Text: "，核对 {{日期}} 及 {{需求}}。"}},
		Groups: []roleGroup{
			{ID: "styles", Name: "Styles", Mode: "always", Members: []string{"a", "b"}},
			{ID: "more", Name: "../灵感", Mode: "demand", Members: []string{}},
			{ID: "ungrouped", Name: "未分组", Mode: "always", Members: []string{}},
		}}
}

func roleFixture(t *testing.T, b *Board) role {
	t.Helper()
	mustOK(t, b.SaveResource(resource{ID: "c", Name: "附录", Text: "关联正文"}))
	mustOK(t, b.SaveResource(resource{ID: "a", Name: "Cue", Text: "阅读 {{日期}}", Fields: []resourceField{{"来源", "样例"}}, Refs: []string{"c"}, Params: []parameter{{Name: "日期", Kind: "date", Value: "2026-10-01"}}}))
	mustOK(t, b.SaveResource(resource{ID: "b", Name: "CUE", Text: "第二份", Refs: []string{"c"}}))
	r := atlasRole()
	var err error
	r.Revision, err = b.SaveRole(r)
	mustOK(t, err)
	return r
}

func TestRoleUpgradeOrderingAndConflicts(t *testing.T) {
	dir := t.TempDir()
	db, err := sql.Open("sqlite", sqliteDSN(filepath.Join(dir, "codepaw.db")))
	mustOK(t, err)
	old := workspaceStore{db: db, dir: dir}
	mustOK(t, old.upgrade(schema[:7]))
	mustOK(t, db.Close())
	b := testBoard(t, dir)
	r := roleFixture(t, b)
	other := testBoard(t, dir)
	backups, err := filepath.Glob(filepath.Join(dir, "backups", "*.db"))
	mustOK(t, err)
	if len(backups) != 1 {
		t.Fatal(backups)
	}
	snap, err := other.WorkspaceChanges(0)
	mustOK(t, err)
	var got role
	if len(snap.Records["roles"]) != 1 {
		t.Fatal(snap)
	}
	mustOK(t, json.Unmarshal(snap.Records["roles"][0], &got))
	r.Updated = got.Updated
	if !reflect.DeepEqual(got, r) {
		t.Fatalf("%#v != %#v", got, r)
	}
	one := latestResource(t, b, "a")
	if err := b.DeleteResource(one.ID, one.Revision); err == nil || !strings.Contains(err.Error(), "Atlas") {
		t.Fatal(err)
	}
	got.Groups[0].Members = []string{"b"}
	got.Groups[1].Members = []string{"a"}
	got.Archived = true
	got.Revision, err = b.SaveRole(got)
	mustOK(t, err)
	if _, err = other.SaveRole(r); !errors.Is(err, errConflict) {
		t.Fatal(err)
	}
	if !errors.Is(other.DeleteRole(r.ID, r.Revision), errConflict) {
		t.Fatal("stale delete")
	}
	next, err := loadRole(other.store.db, got.ID, got.Revision)
	mustOK(t, err)
	if !next.Archived || !reflect.DeepEqual(next.Groups, got.Groups) {
		t.Fatal(next)
	}
	mustOK(t, b.DeleteRole(got.ID, got.Revision))
	mustOK(t, b.DeleteResource(one.ID, one.Revision))
}

func TestRoleInvalidInputs(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	mustOK(t, b.SaveResource(resource{ID: "folder", Kind: "分组", Name: "文件夹"}))
	for _, change := range []func(*role){
		func(r *role) { r.Name = " " },
		func(r *role) { r.Groups[0].Mode = "never" },
		func(r *role) { r.Groups[1].ID = r.Groups[0].ID },
		func(r *role) { r.Groups[1].Members = []string{"a"} },
		func(r *role) { r.Groups[1].Members = []string{"folder"} },
		func(r *role) { r.Groups[1].Members = []string{"codepaw:skill"} },
		func(r *role) { r.Description[0] = rolePart{ResourceID: "c"} },
		func(r *role) { r.Description[0] = rolePart{GroupID: "other"} },
		func(r *role) { r.Description[0] = rolePart{GroupID: "styles", Text: "x"} },
	} {
		candidate := atlasRole()
		candidate.Revision = r.Revision
		change(&candidate)
		if _, err := b.SaveRole(candidate); err == nil {
			t.Fatal("invalid role saved", candidate)
		}
	}
	_, err := loadRole(b.store.db, r.ID, r.Revision)
	mustOK(t, err)
}

func TestRoleSkillRoundTrip(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	for _, name := range []string{"../outside", "A", "bad/name", "a--b", ""} {
		if _, err := b.PrepareRoleSkill(r.ID, r.Revision, name, r.Summary, nil); err == nil {
			t.Fatal(name)
		}
	}
	prepare := func() roleSkillPreview {
		t.Helper()
		p, err := b.PrepareRoleSkill(r.ID, r.Revision, "atlas-design", r.Summary, nil)
		mustOK(t, err)
		return p
	}
	p := prepare()
	if _, err := b.RoleSkillFile(p.Token, "../other"); err == nil {
		t.Fatal("read outside package")
	}
	if p.Count != 3 || len(p.Files) != 4 || !slices.Contains(p.Files, "references/styles/cue.md") {
		t.Fatal(p)
	}
	entry, err := b.RoleSkillFile(p.Token, "SKILL.md")
	mustOK(t, err)
	for _, want := range []string{"从 Styles", "[Cue](references/styles/cue.md)", "2026-10-01", "向用户询问「需求」"} {
		if !strings.Contains(entry, want) {
			t.Fatal(entry)
		}
	}
	if strings.Contains(entry, "{{") {
		t.Fatal(entry)
	}
	file, err := b.RoleSkillFile(p.Token, "references/styles/cue.md")
	mustOK(t, err)
	if !strings.Contains(file, "../related/附录.md") || !strings.Contains(file, "来源 = 样例") {
		t.Fatal(file)
	}
	before, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	if len(before.Records["resources"]) != 3 {
		t.Fatal("preview created a record")
	}
	parent := t.TempDir()
	dest, err := b.commitRoleSkill(p.Token, parent)
	mustOK(t, err)
	if string(getSkillFile(t, dest, "SKILL.md")) != entry {
		t.Fatal("changed after preview")
	}
	if _, err = b.commitRoleSkill(prepare().Token, parent); err == nil {
		t.Fatal("overwrote folder")
	}
	moved := filepath.Join(t.TempDir(), "moved")
	mustOK(t, os.Rename(dest, moved))
	imported, err := b.readSkillFolder(moved)
	mustOK(t, err)
	imported.ID = uuid.NewString()
	mustOK(t, b.SaveResource(*imported))
	if _, err = b.commitRoleSkill(prepare().Token, ""); err == nil {
		t.Fatal("same library name")
	}
	p, err = b.PrepareRoleSkill(r.ID, r.Revision, "atlas-new", r.Summary, nil)
	mustOK(t, err)
	id, err := b.commitRoleSkill(p.Token, "")
	mustOK(t, err)
	item := latestResource(t, b, id)
	mustOK(t, checkSkill(item))
	mustOK(t, b.DeleteRole(r.ID, r.Revision))
	mustOK(t, checkSkill(item))
}

func TestRolePreviewRecheckAndCleanup(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	prepare := func() roleSkillPreview {
		t.Helper()
		p, err := b.PrepareRoleSkill(r.ID, r.Revision, "atlas", r.Summary, nil)
		mustOK(t, err)
		return p
	}
	p := prepare()
	stage, _ := b.rolePreviews.Load(p.Token)
	dir := stage.(*stagedRoleSkill).skill.Skill.Dir
	b.ReleaseRoleSkill(p.Token)
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if _, err := b.commitRoleSkill(p.Token, ""); err == nil {
		t.Fatal("reused cancelled preview")
	}
	p = prepare()
	child := latestResource(t, b, "c")
	child.Text = "变更"
	mustOK(t, b.SaveResource(child))
	if _, err := b.commitRoleSkill(p.Token, ""); !errors.Is(err, errRoleChanged) {
		t.Fatal(err)
	}
	p = prepare()
	stage, _ = b.rolePreviews.Load(p.Token)
	mustOK(t, os.WriteFile(filepath.Join(stage.(*stagedRoleSkill).skill.Skill.Dir, "references", "styles", "cue.md"), []byte("edited"), 0600))
	if _, err := b.commitRoleSkill(p.Token, t.TempDir()); !errors.Is(err, errSkillChanged) {
		t.Fatal(err)
	}
	p = prepare()
	r.Name = "New"
	if _, err := b.SaveRole(r); err != nil {
		t.Fatal(err)
	}
	if _, err := b.commitRoleSkill(p.Token, ""); !errors.Is(err, errRoleChanged) {
		t.Fatal(err)
	}
}

func TestRoleSkillParametersAndPlainRole(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	values := paramValues{"日期": "2026-12-01", "需求": "发布流程"}
	p, err := b.PrepareRoleSkill(r.ID, r.Revision, "atlas", r.Summary, values)
	mustOK(t, err)
	if len(p.Fields) != 2 {
		t.Fatal(p.Fields)
	}
	entry, err := b.RoleSkillFile(p.Token, "SKILL.md")
	mustOK(t, err)
	doc, err := b.RoleSkillFile(p.Token, "references/styles/cue.md")
	mustOK(t, err)
	if !strings.Contains(entry, "发布流程") || !strings.Contains(doc, values["日期"]) || strings.Contains(entry, "{{") {
		t.Fatal(entry, doc)
	}
	b.ReleaseRoleSkill(p.Token)
	values["日期"] = "invalid"
	if _, err = b.PrepareRoleSkill(r.ID, r.Revision, "atlas", r.Summary, values); err == nil {
		t.Fatal("invalid date")
	}
	r = role{ID: "simple", Name: "作家", Description: []rolePart{{Text: "请写一首诗。"}}}
	r.Revision, err = b.SaveRole(r)
	mustOK(t, err)
	p, err = b.PrepareRoleSkill(r.ID, r.Revision, "作家", "写作", nil)
	mustOK(t, err)
	if len(p.Files) != 1 || p.Count != 0 {
		t.Fatal(p)
	}
	_, err = b.commitRoleSkill(p.Token, "")
	mustOK(t, err)
	r.Description = []rolePart{{Text: "password=hidden-value"}}
	r.Revision, err = b.SaveRole(r)
	mustOK(t, err)
	if _, err = b.PrepareRoleSkill(r.ID, r.Revision, "private", "检查", nil); err == nil {
		t.Fatal("exported suspected credentials")
	}
}

func TestRoleSkillToolsAndFiles(t *testing.T) {
	b := testBoard(t, t.TempDir())
	mcp := newMCPResource("工具集", &mcpSpec{Transport: "stdio", Command: "PRIVATE_COMMAND", Tools: []string{"read", "list", "write"}})
	mcp.Revision = ""
	mustOK(t, b.SaveResource(mcp))
	r := role{ID: "echo", Name: "Echo", Description: []rolePart{{Text: "检查文本"}}}
	g := roleGroup{ID: "ref", Name: "技能", Mode: "demand"}
	for _, tool := range []string{"read", "list"} {
		skill := sampleSkill()
		skill.Refs = []string{mcp.ID}
		skill.MCPTools = map[string][]string{mcp.ID: {tool}}
		skill.Edits = &skillEdits{Inline: map[string]string{"scripts/run.js": "// " + tool}}
		mustOK(t, b.SaveResource(skill))
		g.Members = append(g.Members, skill.ID)
	}
	r.Groups = []roleGroup{g}
	var err error
	r.Revision, err = b.SaveRole(r)
	mustOK(t, err)
	turnReq := roleTurnRequest{ID: r.ID, Revision: r.Revision}
	turnPlan, err := b.PreviewRoleTurn(turnReq)
	mustOK(t, err)
	if len(turnPlan.Demand) != 2 || len(turnPlan.Sources) != 2 || !slices.Equal(turnPlan.Tools[mcp.ID], []string{"read", "list"}) || strings.Contains(turnPlan.Text, "PRIVATE_COMMAND") {
		t.Fatal("unexpected role tools", turnPlan.Tools, turnPlan.Sources)
	}
	turnReq.Stamp = turnPlan.Stamp
	p, err := b.PrepareRoleSkill(r.ID, r.Revision, "echo", "检查", nil)
	mustOK(t, err)
	if len(p.Files) != 5 {
		t.Fatal(p)
	}
	entry, err := b.RoleSkillFile(p.Token, "SKILL.md")
	mustOK(t, err)
	if !strings.Contains(entry, "read、list") || !strings.Contains(entry, "按任务需要") || strings.Contains(entry, "PRIVATE_COMMAND") || strings.Contains(entry, mcp.ID) {
		t.Fatal(entry)
	}
	id, err := b.commitRoleSkill(p.Token, "")
	mustOK(t, err)
	saved := latestResource(t, b, id)
	if !slices.Equal(saved.MCPTools[mcp.ID], []string{"read", "list"}) {
		t.Fatal(saved)
	}
	p, err = b.PrepareRoleSkill(r.ID, r.Revision, "echo-2", "检查", nil)
	mustOK(t, err)
	source := latestResource(t, b, g.Members[0])
	mustOK(t, os.WriteFile(filepath.Join(source.Skill.Dir, "scripts", "run.js"), []byte("new"), 0600))
	if _, err = b.roleTurn(turnReq, true); err == nil {
		t.Fatal("sent a modified skill")
	}
	if _, err = b.commitRoleSkill(p.Token, ""); !errors.Is(err, errRoleChanged) {
		t.Fatal(err)
	}
	mustOK(t, checkSkill(saved))
}
