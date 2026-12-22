package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestOutputDocuments(t *testing.T) {
	dir := t.TempDir()
	project := filepath.Join(dir, "项目")
	if err := os.MkdirAll(filepath.Join(project, "文档"), 0700); err != nil {
		t.Fatal(err)
	}
	makeFile := func(name string) {
		t.Helper()
		if err := os.WriteFile(name, []byte("test"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	valid := []string{"文档/年度 预算.XLSX", "合同.docx", "记录.doc", "旧表.xls", "附件.Pdf"}
	for _, name := range valid {
		want := filepath.Join(project, name)
		makeFile(want)
		for _, path := range []string{name, want} {
			got, err := documentPath(project, path)
			if err != nil || got != want {
				t.Fatalf("%q: got %q, %v", path, got, err)
			}
		}
	}
	outside := filepath.Join(dir, "outside.pdf")
	makeFile(outside)
	blocked := []string{"file.pdf.exe", "report.docx.lnk", "data.csv", "demo.pptx", "setup.cmd", "a.xlsm"}
	for _, name := range blocked {
		makeFile(filepath.Join(project, name))
	}
	if err := os.Mkdir(filepath.Join(project, "folder.pdf"), 0700); err != nil {
		t.Fatal(err)
	}
	blocked = append(blocked, "../outside.pdf", outside, "missing.pdf", "folder.pdf", "https://host/test.docx", "setup.cmd:a.pdf")
	if err := os.Symlink(outside, filepath.Join(project, "linked.pdf")); err == nil {
		blocked = append(blocked, "linked.pdf")
	}
	if err := os.Symlink(dir, filepath.Join(project, "linked")); err == nil {
		blocked = append(blocked, "linked/outside.pdf")
	}
	board := new(Board)
	if filepath.VolumeName(project) != "" {
		extended := "//?/" + filepath.ToSlash(project)
		if found := board.ExistingDocuments(extended, valid); !slices.Equal(found, valid) {
			t.Fatalf("extended local project path: %v", found)
		}
	}
	if found := board.ExistingDocuments(project, slices.Concat(valid, blocked)); !slices.Equal(found, valid) {
		t.Fatalf("unexpected documents: %v", found)
	}
	if err := os.Remove(filepath.Join(project, valid[0])); err != nil {
		t.Fatal(err)
	}
	if err := board.OpenDocument(project, valid[0]); err == nil {
		t.Fatal("a missing file should not reach the shell")
	}
}
