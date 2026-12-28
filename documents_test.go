package main

import (
	"bytes"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestPreviewImage(t *testing.T) {
	dir := t.TempDir()
	project := filepath.Join(dir, "project")
	if err := os.MkdirAll(filepath.Join(project, "images"), 0700); err != nil {
		t.Fatal(err)
	}
	png, err := os.ReadFile("public/codepaw.png")
	if err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string][]byte{
		"images/猫 Cat.PNG": png, "bad.png": []byte("<html>text</html>"), "wrong.jpg": png,
		"../private.png": png, "empty.png": nil, "huge.png": png,
	} {
		if err := os.WriteFile(filepath.Join(project, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Truncate(filepath.Join(project, "huge.png"), (12<<20)+1); err != nil {
		t.Fatal(err)
	}
	b := new(Board)
	got, err := b.PreviewImage(project, "images/猫 Cat.PNG")
	if err != nil || got["type"] != "image/png" || got["size"] != len(png) || !bytes.Equal(got["data"].([]byte), png) {
		t.Fatalf("unexpected PNG preview: %v", err)
	}
	for _, name := range []string{"bad.png", "wrong.jpg", "huge.png", "empty.png", "no.png", "../private.png",
		"images/../bad.png", filepath.Join(dir, "private.png"), ".git/config.png", "image.txt", "bad.png:file.png"} {
		if _, err := b.PreviewImage(project, name); err == nil {
			t.Errorf("unexpected image preview of %q", name)
		}
	}
	if os.Symlink(dir, filepath.Join(project, "link")) == nil {
		if _, err := b.PreviewImage(project, "link/private.png"); err == nil {
			t.Fatal("preview followed directory link")
		}
	}
}

func TestPreviewFile(t *testing.T) {
	dir := t.TempDir()
	project := filepath.Join(dir, "工作区")
	if err := os.MkdirAll(filepath.Join(project, "src"), 0700); err != nil {
		t.Fatal(err)
	}
	for path, data := range map[string]string{
		"src/示例 test.ts": "\uFEFF首行\r\n第二行\n", "blank": "",
		"binary": "a\x00b", "invalid": "\xff", "large": strings.Repeat("a", projectTextLimit+1),
		"../outside": "not in project",
	} {
		if err := os.WriteFile(filepath.Join(project, path), []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	b := new(Board)
	if text, err := b.PreviewFile(project, "src/示例 test.ts"); err != nil || text != "首行\r\n第二行\n" {
		t.Fatalf("source %q: %v", text, err)
	}
	if text, err := b.PreviewFile(project, "blank"); err != nil || text != "" {
		t.Fatal("empty text file", err)
	}
	blocked := []string{"src", "missing", "binary", "invalid", "large", "../outside", filepath.Join(dir, "outside"), ".git/config", "blank:stream", "src/../blank"}
	if os.Symlink(dir, filepath.Join(project, "link")) == nil {
		blocked = append(blocked, "link/outside")
	}
	for _, name := range blocked {
		if _, err := b.PreviewFile(project, name); err == nil {
			t.Errorf("unexpected preview of %q", name)
		}
	}
}

func TestReplyFileLocation(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "期刊匹配")
	mustOK(t, os.Mkdir(dir, 0700))
	// Absolute links in replies use the volume root and a checked relative
	// path. Exercise the same split with a real local document and preview.
	root := filepath.VolumeName(dir) + "/"
	for _, name := range []string{"统计问卷 100% #1-已匹配ID.xlsx", "说明.md"} {
		path := filepath.Join(dir, name)
		mustOK(t, os.WriteFile(path, []byte("文件内容"), 0600))
		rel := strings.TrimPrefix(filepath.ToSlash(path), root)
		if got, err := documentPath(root, rel); err != nil || got != path {
			t.Fatalf("reply link %q: %q, %v", rel, got, err)
		}
		if name == "说明.md" {
			if got, err := new(Board).PreviewFile(root, rel); err != nil || got != "文件内容" {
				t.Fatalf("reply preview %q: %q, %v", rel, got, err)
			}
		}
		mustOK(t, os.Remove(path))
		if _, err := documentPath(root, rel); err == nil {
			t.Fatalf("opened missing file %q", rel)
		}
	}
}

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
	valid := []string{
		"文档/年度 预算.XLSX", "合同.docx", "记录.doc", "旧表.xls", "附件.Pdf",
		"演示.ppt", "文档/总结.PPTX", "文档/质量核查 100% #1.HTML", "主页.htm",
	}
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
	blocked := []string{"file.pdf.exe", "report.docx.lnk", "data.csv", "demo.pptm", "setup.cmd", "a.xlsm", "test.hta", "test.html.exe", "link.pptx.lnk"}
	for _, name := range blocked {
		makeFile(filepath.Join(project, name))
	}
	if err := os.Mkdir(filepath.Join(project, "folder.pdf"), 0700); err != nil {
		t.Fatal(err)
	}
	blocked = append(blocked, "../outside.pdf", outside, "missing.pdf", "folder.pdf", "https://host/test.docx", "setup.cmd:a.pdf")
	blocked = append(blocked, "../outside.html", "missing.htm", "https://host/path.html", "setup.cmd:demo.html", "file:///outside.ppt")
	if err := os.Symlink(outside, filepath.Join(project, "linked.pdf")); err == nil {
		blocked = append(blocked, "linked.pdf")
	}
	if err := os.Symlink(dir, filepath.Join(project, "linked")); err == nil {
		blocked = append(blocked, "linked/outside.pdf")
	}
	board := testBoard(t, t.TempDir())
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
	for _, name := range blocked {
		if err := board.OpenDocument(project, name); err == nil {
			t.Fatalf("unexpected open of %q", name)
		}
	}
}

func TestHTMLDocumentURL(t *testing.T) {
	path := "D:/报告/质量核查 100% #1 & 2.html"
	raw := documentURL(filepath.FromSlash(path))
	u, err := url.Parse(raw)
	if err != nil || !strings.HasPrefix(raw, "file:///D:/") || strings.ContainsAny(raw, " #") ||
		u.Path != "/"+path || u.Fragment != "" || u.Host != "" || u.RawQuery != "" {
		t.Fatalf("invalid local file URL %q: %v", raw, err)
	}
}
