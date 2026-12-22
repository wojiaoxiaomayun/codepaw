package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestPickedAttachments(t *testing.T) {
	root := t.TempDir()
	write := func(name string, data []byte) string {
		t.Helper()
		path := filepath.Join(root, name)
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	png := bytes.Repeat([]byte{42}, 150<<10)
	paths := []string{
		write("说明 文件.md", []byte("你好")),
		write("图.PNG", png),
		write("文档.pdf", []byte("%PDF-1.7")),
		write("空白.txt", nil),
		root,
		filepath.Join(root, "gone.xlsx"),
		write("大文件.md", make([]byte, 129<<10)),
		write("超出总量.md", make([]byte, 128<<10)),
	}
	got := pickedAttachments(paths, []string{"md", "txt"})
	if len(got) != len(paths) || string(got[0].Data) != "你好" || !bytes.Equal(got[1].Data, png) {
		t.Fatal("lost native file selection or inline content")
	}
	for i, file := range got {
		if file.Path != paths[i] || (i >= 2 && len(file.Data) != 0) {
			t.Fatalf("unexpected selection at %d: %s, %d bytes", i, file.Path, len(file.Data))
		}
	}
	many := pickedAttachments(append(paths, paths...), []string{"md"})
	if len(many) != 9 || many[8].Data != nil {
		t.Fatal("picker must bound the files it reads")
	}
}

func TestLocalFilesExcludedFromConversationReferences(t *testing.T) {
	if got := referencePrompt("检查表格\n\n[本地文件 \"预算.xlsx\"]\nD:\\private\\预算.xlsx\n[/本地文件]"); got != "检查表格" {
		t.Fatalf("unexpected reference %q", got)
	}
}
