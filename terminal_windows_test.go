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

func TestTerminalURL(t *testing.T) {
	for _, raw := range []string{
		"http://localhost:5173/", "http://127.0.0.1:3000", "http://[::1]:8080/test",
		"https://example.com/docs?q=hello%20world&lang=zh#section", "HTTPS://example.com/中文",
	} {
		if !validTerminalURL(raw) {
			t.Errorf("expected browser URL: %q", raw)
		}
	}
	for _, raw := range []string{
		"", "http:", "https:example.com", "http://:3000", "//example.com",
		"file:///C:/temp/readme", "javascript:alert(1)", "data:text/html,test", "vscode://file/test",
		"https://user:pass@example.com/", "https://example.com/\nfoo", "https://example.com/\"foo",
		"https://example.com\\test", "http://example.com/\x00", "http://localhost:badport/",
	} {
		if validTerminalURL(raw) {
			t.Errorf("unexpected browser URL: %q", raw)
		}
	}
}

func TestTerminalProfile(t *testing.T) {
	root := t.TempDir()
	t.Setenv("LOCALAPPDATA", root)
	dir := filepath.Join(root, "Microsoft", "Windows Terminal")
	mustOK(t, os.MkdirAll(dir, 0700))
	file := filepath.Join(dir, "settings.json")
	settings := `{
		// User files can have comments and trailing commas.
		"defaultProfile": "{61C54BBD-C2C6-5271-96E7-009A87FF44BF}",
		"profiles": {
			"defaults": {"font":{"face":"Example","size":11.5},"cursorShape":"underscore"},
			"list": [
				{"name":"Other","font":{"face":"Other"}},
				{"guid":"{61c54bbd-c2c6-5271-96e7-009a87ff44bf}","font":{"face":"Powerline"},
				"colorScheme":{"dark":"Test Dark","light":"Test Light"},"foreground":"#AAbbcc"},
			],
		},
		"schemes":[
			{"name":"Test Dark","background":"#282C34","purple":"#123456","cursorColor":"#abcdef","green":"invalid"},
			{"name":"Test Light","background":"#FFFFFF","foreground":"#333333"}
		]
	}`
	mustOK(t, os.WriteFile(file, []byte(settings), 0600))
	shell, err := terminalShell()
	mustOK(t, err)
	if !strings.EqualFold(filepath.Base(shell), "powershell.exe") {
		t.Fatal("did not select Windows PowerShell", shell)
	}
	style := new(Board).TerminalStyle()
	if style.Font != "Powerline" || style.Size != 11.5 || style.Cursor != "underscore" ||
		style.Dark["background"] != "#282C34" || style.Dark["magenta"] != "#123456" ||
		style.Dark["cursor"] != "#abcdef" || style.Dark["green"] != "" ||
		style.Light["background"] != "#FFFFFF" || style.Light["foreground"] != "#AAbbcc" {
		t.Fatalf("incorrect terminal style: %+v", style)
	}
	mustOK(t, os.WriteFile(file, []byte("invalid JSON"), 0600))
	style = new(Board).TerminalStyle()
	if style.Font != "" || len(style.Dark)+len(style.Light) != 0 {
		t.Fatal("malformed profile should fall back to app defaults")
	}
}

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
	// Install a predictable prompt only in this test shell. After Ctrl+C the
	// shell can discard keystrokes until it is ready for the next command.
	if err = b.TerminalWrite(id, "function prompt { 'shell-' + 'ready> ' }\r"); err != nil {
		t.Fatal(err)
	}
	readTo("shell-ready>")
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
	readTo("shell-ready>")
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
	if _, err := b.TerminalClipboardText(id); err == nil {
		t.Fatal("clipboard read for closed tab")
	}
}
