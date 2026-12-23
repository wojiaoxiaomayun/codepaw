package main

import (
	"context"
	"encoding/base64"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestProjectScripts(t *testing.T) {
	b := new(Board)
	p := t.TempDir()
	dir := filepath.Join(p, "web")
	mustOK(t, os.Mkdir(dir, 0700))
	f := filepath.Join(dir, "package.json")
	mustOK(t, os.WriteFile(f, []byte(`{"scripts":{"dev":"vite","ship":"publish"},"packageManager":"pnpm@10.1"}`), 0600))
	scripts, err := b.ProjectScripts(p, "web")
	mustOK(t, err)
	if scripts.Manager != "pnpm" || scripts.Scripts["dev"] != "vite" {
		t.Fatal(scripts)
	}
	mustOK(t, os.WriteFile(f, []byte(`{"scripts":{"test":"echo ok"}}`), 0600))
	mustOK(t, os.WriteFile(filepath.Join(dir, "yarn.lock"), nil, 0600))
	scripts, err = b.ProjectScripts(p, "web")
	mustOK(t, err)
	if scripts.Manager != "yarn" {
		t.Fatal(scripts)
	}
	if _, err = b.ProjectScripts(dir, ".."); err == nil {
		t.Fatal("directory escape")
	}
	if _, err = b.CommandStart(p, projectCommand{Dir: p, Command: "echo nope"}); err == nil {
		t.Fatal("absolute directory")
	}
	if _, err = b.CommandStart(p, projectCommand{Command: "echo nope", Env: map[string]string{"a=b": "x"}}); err == nil {
		t.Fatal("bad env")
	}
}

func TestProjectCommand(t *testing.T) {
	b := new(Board)
	defer b.ports.close()
	defer b.closeTerminals()
	t.Setenv("CP_CHECK", "original")
	p := t.TempDir()
	mustOK(t, os.Mkdir(filepath.Join(p, "中文 & web"), 0700))
	task := projectCommand{Dir: "中文 & web", Command: `Write-Output "result=$env:CP_CHECK"
 if ((Split-Path -Leaf $PWD) -ne '中文 & web') { exit 42 }
 exit 7`, Env: map[string]string{"CP_CHECK": "ok=42 & echo"}}
	id, err := b.CommandStart(p, task)
	mustOK(t, err)
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Second)
	defer cancel()
	var out strings.Builder
	for {
		chunk, err := b.CommandRead(ctx, id)
		mustOK(t, err)
		if chunk.Data == "" {
			if chunk.ExitCode != 7 || !strings.Contains(out.String(), "result=ok=42 & echo") {
				t.Fatalf("exit %d output %q", chunk.ExitCode, out.String())
			}
			break
		}
		data, err := base64.StdEncoding.DecodeString(chunk.Data)
		mustOK(t, err)
		out.Write(data)
	}
	if b.terminals.count() != 0 || os.Getenv("CP_CHECK") != "original" {
		t.Fatal("leaked command state")
	}
}

func TestProjectCommandStop(t *testing.T) {
	checkProjectService(t, projectCommand{
		Dir:     "web",
		Command: "& '" + strings.ReplaceAll(os.Args[0], "'", "''") + "' '-test.run=^TestPortFixture$'",
		Env:     map[string]string{"CODEPAW_PORT_FIXTURE": "terminal"},
	}, os.Args[0])
}

func TestProjectCommandNPM(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_PORTS") != "1" {
		t.Skip("opt in to npm script check")
	}
	checkProjectService(t, projectCommand{Dir: "web", Command: "npm run dev"}, "")
}

func checkProjectService(t *testing.T, task projectCommand, executable string) {
	t.Helper()
	b := new(Board)
	defer b.ports.close()
	defer b.closeTerminals()
	p := t.TempDir()
	mustOK(t, os.Mkdir(filepath.Join(p, "web"), 0700))
	if executable == "" {
		mustOK(t, os.WriteFile(filepath.Join(p, "web", "package.json"), []byte(`{"scripts":{"dev":"node server.js"}}`), 0600))
		mustOK(t, os.WriteFile(filepath.Join(p, "web", "server.js"), []byte(`require('net').createServer().listen(0,'127.0.0.1');setTimeout(()=>process.exit(),90000)`), 0600))
	}
	id, err := b.CommandStart(p, task)
	mustOK(t, err)
	for end := time.Now().Add(time.Minute); time.Now().Before(end); time.Sleep(150 * time.Millisecond) {
		list, err := b.ListPortServices()
		mustOK(t, err)
		for _, s := range list {
			if s.Source != "terminal" || s.Project != p || executable != "" && !strings.EqualFold(s.Executable, executable) {
				continue
			}
			b.TerminalClose(id)
			if conn, err := net.DialTimeout("tcp", s.Addresses[0], time.Second); err == nil {
				conn.Close()
				t.Fatal("child service survived stop")
			}
			return
		}
	}
	t.Fatal("no project service found")
}
