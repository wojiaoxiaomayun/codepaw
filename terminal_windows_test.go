package main

import (
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestProjectTerminal(t *testing.T) {
	b := &Board{}
	defer b.closeTerminals()
	dir := filepath.Join(t.TempDir(), "测试 & project")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "fixture.txt"), []byte("test"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := b.TerminalStart(filepath.Join(dir, "fixture.txt"), 80, 25); err == nil {
		t.Fatal("file accepted as directory")
	}
	if _, err := b.TerminalStart(dir, -2, 25); err == nil {
		t.Fatal("invalid width")
	}
	id, err := b.TerminalStart(dir, 100, 16)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 25*time.Second)
	defer cancel()
	var out strings.Builder
	readTo := func(want string) {
		t.Helper()
		for {
			line, err := b.TerminalRead(ctx, id)
			if err != nil {
				t.Fatalf("read: %v: %q", err, out.String())
			}
			if line == "" {
				if want != "" {
					t.Fatalf("unexpected end: %q", out.String())
				}
				return
			}
			data, err := base64.StdEncoding.DecodeString(line)
			if err != nil {
				t.Fatal(err)
			}
			out.Write(data)
			if want != "" && strings.Contains(out.String(), want) {
				return
			}
		}
	}
	readTo("project>")
	if err = b.TerminalResize(id, 120, 22); err != nil {
		t.Fatal(err)
	}
	if err = b.TerminalWrite(id, "$n=40; if(Test-Path ./fixture.txt){Write-Output ('目录' + '正确')}\r"); err != nil {
		t.Fatal(err)
	}
	readTo("目录正确")
	if err = b.TerminalWrite(id, "Write-Output ('kept-' + ($n+2))\r"); err != nil {
		t.Fatal(err)
	}
	readTo("kept-42")
	if err = b.TerminalWrite(id, "Write-Output ('sleep' + '-started'); Start-Sleep -Seconds 60\r"); err != nil {
		t.Fatal(err)
	}
	readTo("sleep-started")
	if err = b.TerminalWrite(id, "\x03"); err != nil {
		t.Fatal(err)
	}
	out.Reset()
	readTo("project>")
	if err = b.TerminalWrite(id, "exit\r"); err != nil {
		t.Fatal(err)
	}
	readTo("")
	if b.terminals.count() != 0 {
		t.Fatal("exited shell retained")
	}
	id, err = b.TerminalStart(dir, 80, 15)
	if err != nil {
		t.Fatal(err)
	}
	b.TerminalClose(id)
	b.TerminalClose(id)
	if b.TerminalWrite(id, "x") == nil {
		t.Fatal("write to closed tab")
	}
}
