package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestLibraryRoundTrip(t *testing.T) {
	src := testBoard(t, t.TempDir())
	mcp := newMCPResource("项目服务", &mcpSpec{Transport: "stdio", Command: "PRIVATE_COMMAND", Tools: []string{"read"}})
	mcp.Revision = ""
	mustOK(t, src.SaveResource(mcp))
	skill := sampleSkill()
	skill.Refs = []string{mcp.ID}
	skill.MCPTools = map[string][]string{mcp.ID: {"read"}}
	skill.Edits = &skillEdits{Inline: map[string]string{"scripts/check.js": "doNotRun()", "assets/图.png": "\x00\x01\x00"}}
	mustOK(t, src.SaveResource(skill))
	mustOK(t, src.SaveResource(resource{ID: "guide", Name: "指南", Text: "起始内容", Favorite: true, Tags: "标签", Fields: []resourceField{{"字段", "值"}}}))
	mustOK(t, src.SaveResource(resource{ID: "folder", Name: "分组", Kind: "分组"}))
	mustOK(t, src.SaveResource(resource{ID: "example", Name: "示例", Parent: "folder", Text: "引用"}))
	guide := latestResource(t, src, "guide")
	guide.Refs = []string{"example"}
	guide.Params = []parameter{{Name: "素材", Kind: "resource", Value: "example"}}
	guide.Parent = "folder"
	mustOK(t, src.SaveResource(guide))
	r := role{ID: "author", Name: "作者", Avatar: "✦", Archived: true, Groups: []roleGroup{{ID: "g", Name: "参考", Mode: "demand", Members: []string{"guide", skill.ID, mcp.ID}}}, Description: []rolePart{{Text: "检查 "}, {GroupID: "g"}, {ResourceID: "guide"}, {ResourceID: mcp.ID}}}
	_, err := src.SaveRole(r)
	mustOK(t, err)
	exported, err := src.store.exportLibrary(t.Context(), t.TempDir())
	mustOK(t, err)
	if len(exported.Detached) != 2 {
		t.Fatal(exported)
	}
	zipFile, err := zip.OpenReader(exported.Path)
	mustOK(t, err)
	manifest, err := fs.ReadFile(zipFile, "library.json")
	mustOK(t, err)
	zipFile.Close()
	for _, s := range []string{"PRIVATE_COMMAND", mcp.ID, "mcpTools", "codepaw.db", filepath.Base(src.store.dir) + `\\Skills`} {
		if bytes.Contains(manifest, []byte(s)) {
			t.Fatalf("local settings leaked: %s", s)
		}
	}
	dst := testBoard(t, t.TempDir())
	mustOK(t, dst.SaveResource(resource{ID: "example", Name: "已有", Text: "本机修改"}))
	mustOK(t, dst.SaveResource(resource{ID: "other", Name: "指南", Text: "同名资料"}))
	preview, err := dst.previewLibrary(t.Context(), exported.Path)
	mustOK(t, err)
	if len(preview.Items) != 5 || len(preview.Detached) != 2 {
		t.Fatal(preview)
	}
	var count int
	mustOK(t, dst.store.db.QueryRow("SELECT count(*) FROM resources").Scan(&count))
	if count != 2 {
		t.Fatal("preview changed the database")
	}
	if _, err = dst.store.getSkill(skill.ID); err == nil {
		t.Fatal("preview published files")
	}
	mustOK(t, dst.MergeLibrary(preview.Token))
	if dst.MergeLibrary(preview.Token) == nil {
		t.Fatal("reused preview")
	}
	got := latestResource(t, dst, "guide")
	if got.Parent != "folder" || !got.Favorite || !reflect.DeepEqual(got.Fields, guide.Fields) || !reflect.DeepEqual(got.Params, guide.Params) || !reflect.DeepEqual(got.Refs, guide.Refs) {
		t.Fatal(got)
	}
	if latestResource(t, dst, "example").Text != "本机修改" || latestResource(t, dst, "other").Text != "同名资料" {
		t.Fatal("lost local data")
	}
	restored, err := dst.store.getSkill(skill.ID)
	mustOK(t, err)
	mustOK(t, checkSkill(restored))
	if len(restored.Refs) != 0 || restored.Skill.Dir != filepath.Join(dst.store.dir, "Skills", skill.ID) || string(getSkillFile(t, restored.Skill.Dir, "assets/图.png")) != "\x00\x01\x00" {
		t.Fatal(restored)
	}
	var rev string
	mustOK(t, dst.store.db.QueryRow("SELECT revision FROM roles WHERE id=?", r.ID).Scan(&rev))
	saved, err := loadRole(dst.store.db, r.ID, rev)
	mustOK(t, err)
	if !saved.Archived || !reflect.DeepEqual(saved.Groups[0].Members, []string{"guide", skill.ID}) || saved.Description[3].Text != "项目服务" || saved.Description[2].ResourceID != "guide" {
		t.Fatal(saved)
	}
	again, err := dst.previewLibrary(t.Context(), exported.Path)
	mustOK(t, err)
	for _, entry := range again.Items {
		if entry.Local == "" {
			t.Fatal("duplicate on repeat import", entry)
		}
	}
	dst.ReleaseLibraryImport(again.Token)
	if dst.MergeLibrary(again.Token) == nil {
		t.Fatal("used cancelled preview")
	}
}

func TestLibraryRollback(t *testing.T) {
	src := testBoard(t, t.TempDir())
	roleFixture(t, src)
	a, b := sampleSkill(), sampleSkill()
	b.Name = "second"
	mustOK(t, src.SaveResource(a))
	mustOK(t, src.SaveResource(b))
	x, err := src.store.exportLibrary(t.Context(), t.TempDir())
	mustOK(t, err)
	dst := testBoard(t, t.TempDir())
	preview, err := dst.previewLibrary(t.Context(), x.Path)
	mustOK(t, err)
	mustOK(t, dst.SaveResource(resource{ID: "a", Name: "并发写入"}))
	if err = dst.MergeLibrary(preview.Token); err == nil {
		t.Fatal("stale preview accepted")
	}
	preview, err = dst.previewLibrary(t.Context(), x.Path)
	mustOK(t, err)
	dir, err := dst.store.skillDirectory(b.ID)
	mustOK(t, err)
	mustOK(t, os.Mkdir(dir, 0700))
	mustOK(t, os.WriteFile(filepath.Join(dir, "keep"), []byte("mine"), 0600))
	if err = dst.MergeLibrary(preview.Token); err == nil {
		t.Fatal("overwrote orphaned directory")
	}
	if _, err = os.Stat(filepath.Join(dst.store.dir, "Skills", a.ID)); !os.IsNotExist(err) {
		t.Fatal("first skill left on disk", err)
	}
	if string(getSkillFile(t, dir, "keep")) != "mine" {
		t.Fatal("lost existing skill")
	}
	var n int
	mustOK(t, dst.store.db.QueryRow("SELECT (SELECT count(*) FROM resources)+(SELECT count(*) FROM roles)").Scan(&n))
	if n != 1 {
		t.Fatal("partial write", n)
	}
	staged, err := filepath.Glob(filepath.Join(dst.store.dir, ".import-library-*"))
	if err != nil || len(staged) > 0 {
		t.Fatal("leaked staging directories", staged)
	}
}

func TestLibrarySkillChange(t *testing.T) {
	src := testBoard(t, t.TempDir())
	skill := sampleSkill()
	mustOK(t, src.SaveResource(skill))
	backup, err := src.store.exportLibrary(t.Context(), t.TempDir())
	mustOK(t, err)
	dst := testBoard(t, t.TempDir())
	preview, err := dst.previewLibrary(t.Context(), backup.Path)
	mustOK(t, err)
	staged, _ := dst.libraryJobs.Load(preview.Token)
	extra := filepath.Join(staged.(*libraryImport).dir, "Skills", skill.ID, "new.sh")
	mustOK(t, os.WriteFile(extra, []byte("unexpected"), 0600))
	if dst.MergeLibrary(preview.Token) == nil {
		t.Fatal("changed staged files were accepted")
	}
	if _, err = os.Stat(filepath.Join(dst.store.dir, "Skills")); !os.IsNotExist(err) {
		t.Fatal("preview or failed validation published a directory")
	}
	local := latestResource(t, src, skill.ID)
	mustOK(t, os.WriteFile(filepath.Join(local.Skill.Dir, "changed.txt"), []byte("local edit"), 0600))
	if _, err = src.store.exportLibrary(t.Context(), t.TempDir()); err == nil {
		t.Fatal("exported a stale skill")
	}
}

func TestLibraryInvalidArchive(t *testing.T) {
	dst := testBoard(t, t.TempDir())
	for _, bad := range []string{"format", "version", "duplicate", "missing", "cycle", "mcp", "skill", "traversal", "link"} {
		t.Run(bad, func(t *testing.T) {
			m := libraryManifest{Format: libraryFormat, Version: libraryVersion, Resources: []resource{{ID: "doc", Name: "文档"}}}
			switch bad {
			case "format":
				m.Format = "other"
			case "version":
				m.Version++
			case "duplicate":
				m.Resources = append(m.Resources, m.Resources[0])
			case "missing":
				m.Resources[0].Refs = []string{"unknown"}
			case "cycle":
				m.Resources[0].Refs = []string{"doc"}
			case "mcp":
				m.Resources[0].MCP = &mcpSpec{Command: "test"}
			case "skill":
				m.Resources = append(m.Resources, sampleSkill())
			}
			path := filepath.Join(t.TempDir(), "test.zip")
			f, err := os.Create(path)
			mustOK(t, err)
			z := zip.NewWriter(f)
			out, err := z.Create("library.json")
			mustOK(t, err)
			mustOK(t, json.NewEncoder(out).Encode(m))
			if bad == "traversal" {
				_, err = z.Create("../outside")
				mustOK(t, err)
			}
			if bad == "link" {
				header := &zip.FileHeader{Name: "link"}
				header.SetMode(os.ModeSymlink)
				_, err = z.CreateHeader(header)
				mustOK(t, err)
			}
			mustOK(t, z.Close())
			mustOK(t, f.Close())
			if _, err = dst.previewLibrary(t.Context(), path); err == nil {
				t.Fatal("accepted", bad)
			}
		})
	}
}
