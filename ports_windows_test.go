package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// The server owns a listener itself and starts a second process only after
// the test attaches the job. That child outlives the server and may add a port.
func TestPortFixture(t *testing.T) {
	role := os.Getenv("CODEPAW_PORT_FIXTURE")
	if role == "" {
		return
	}
	// A pair of real ConPTY shells can take longer to start on busy hosts.
	// Keep the first listener alive while the second shell loads its profile.
	if role != "terminal" {
		time.AfterFunc(30*time.Second, func() { os.Exit(2) })
	}
	listen := func(network, address string) net.Listener {
		l, err := net.Listen(network, address)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Println(l.Addr())
		return l
	}
	first := listen("tcp4", "127.0.0.1:0")
	defer first.Close()
	if role == "terminal" {
		time.Sleep(90 * time.Second)
		return
	}
	if role == "hold" {
		time.Sleep(15 * time.Second)
		return
	}
	var signal [1]byte
	if _, err := os.Stdin.Read(signal[:]); err != nil {
		return
	}
	if role == "server" || role == "tree" || role == "shell" {
		cmd := exec.Command(os.Args[0], "-test.run=^TestPortFixture$")
		cmd.Env = append(os.Environ(), "CODEPAW_PORT_FIXTURE=child")
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
		hideConsole(cmd)
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		cmd.Process.Release()
		if role == "tree" {
			// Keep the parent alive until the test has observed the child once.
			time.Sleep(25 * time.Second)
		}
		os.Exit(0)
	}
	second := listen("tcp6", "[::1]:0")
	defer second.Close()
	_, _ = os.Stdin.Read(signal[:])
}

func startPortFixture(t *testing.T, b *Board, role string) (string, func() string) {
	t.Helper()
	cmd := exec.Command(os.Args[0], "-test.run=^TestPortFixture$")
	hideConsole(cmd)
	cmd.Env = append(os.Environ(), "CODEPAW_PORT_FIXTURE="+role)
	// Keep the test ends of both pipes open across the server exiting.
	input, stdin, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer input.Close()
	t.Cleanup(func() { stdin.Close() })
	out, write, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { out.Close() })
	cmd.Stdin, cmd.Stdout, cmd.Stderr = input, write, os.Stderr
	err = cmd.Start()
	write.Close()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if cmd.ProcessState == nil {
			cmd.Process.Kill()
			cmd.Wait()
		}
	})
	switch role {
	case "shell":
		mustOK(t, b.ports.attachTerminal("tab", "project", cmd.Process))
	case "tree":
		// Simulate tracking by parentage alone without killing the fixture.
		mustOK(t, b.ports.portGroup.attach(cmd.Process, 0))
		mustOK(t, windows.CloseHandle(b.ports.job))
		b.ports.job = 0
		b.ports.jobErr = windows.ERROR_ACCESS_DENIED
	default:
		mustOK(t, b.ports.attach(cmd.Process))
	}
	scanner := bufio.NewScanner(out)
	read := func() string {
		if !scanner.Scan() {
			t.Fatal("missing port fixture response", scanner.Err())
		}
		return scanner.Text()
	}
	root := read()
	if list, err := b.ListPortServices(); err != nil || slices.ContainsFunc(list, func(s portService) bool {
		return slices.Contains(s.Addresses, root)
	}) {
		t.Fatal("server should not appear", list, err)
	}
	next := func() string {
		if _, err := stdin.Write([]byte{1}); err != nil {
			t.Fatal(err)
		}
		return read()
	}
	first := next()
	if role == "tree" {
		if err := b.ports.observeTree(); err != nil {
			t.Fatal(err)
		}
		if err := cmd.Process.Kill(); err != nil {
			t.Fatal(err)
		}
		_ = cmd.Wait()
		return first, next
	}
	if err := cmd.Wait(); err != nil {
		t.Fatal(err)
	}
	if role == "shell" {
		b.ports.terminalExited("tab")
	}
	return first, next
}

func TestPortServices(t *testing.T) {
	a, b := new(Board), new(Board)
	defer a.ports.close()
	defer b.ports.close()
	addr, addPort := startPortFixture(t, a, "server")
	other, _ := startPortFixture(t, b, "tree")
	one := func(board *Board, want string) portService {
		t.Helper()
		list, err := board.ListPortServices()
		if err != nil || len(list) != 1 || !slices.Contains(list[0].Addresses, want) {
			t.Fatalf("want only the owner of %s, got %v, %v", want, list, err)
		}
		return list[0]
	}
	original := one(a, addr)
	if original.Source != "codex" || original.Project != "" {
		t.Fatalf("unexpected Codex origin: %+v", original)
	}
	outside := one(b, other)
	if err := a.StopPortService(outside.ID); !errors.Is(err, errPortChanged) {
		t.Fatal("accepted another instance's listener", err)
	}
	extra := addPort()
	if err := a.StopPortService(original.ID); !errors.Is(err, errPortChanged) {
		t.Fatal("accepted stale confirmation", err)
	}
	now := one(a, addr)
	if now.PID != original.PID || len(now.Addresses) != 2 || !slices.Contains(now.Addresses, extra) {
		t.Fatal("expected both listeners under the same process", now)
	}
	for _, address := range now.Addresses {
		if err := a.StopPort(now.ID, netip.MustParseAddrPort(address).Port()); !errors.Is(err, errSharedPorts) {
			t.Fatal("per-port stop must reject a shared process", err)
		}
		conn, err := net.DialTimeout("tcp", address, time.Second)
		if err != nil {
			t.Fatal("shared listener was closed", err)
		}
		conn.Close()
	}
	reconnected, _ := startPortFixture(t, a, "server")
	if list, err := a.ListPortServices(); err != nil || len(list) != 2 {
		t.Fatal("lost listeners after reconnecting", list, err)
	}
	if err := a.StopPortService(now.ID); err != nil {
		t.Fatal(err)
	}
	remaining := one(a, reconnected)
	if err := a.StopPortService(now.ID); !errors.Is(err, errPortChanged) {
		t.Fatal("accepted old stop request", err)
	}
	child, err := windows.OpenProcess(windows.SYNCHRONIZE, false, remaining.PID)
	mustOK(t, err)
	defer windows.CloseHandle(child)
	a.ports.close()
	if status, err := windows.WaitForSingleObject(child, 2000); err != nil || status != windows.WAIT_OBJECT_0 {
		t.Fatalf("Codex child survived job close: status %d, err %v", status, err)
	}
	one(b, other)
	// A PID alone is not proof of ownership after a process has exited.
	b.ports.known[outside.PID]--
	if err := b.StopPortService(outside.ID); !errors.Is(err, errPortChanged) {
		t.Fatal("accepted a mismatched creation time", err)
	}
	b.ports.close()
	conn, err := net.DialTimeout("tcp", other, time.Second)
	if err != nil {
		t.Fatal("closing the tracker should not stop services outside its job", err)
	}
	conn.Close()
}

func TestTerminalBackgroundService(t *testing.T) {
	b := new(Board)
	defer b.ports.close()
	codex, _ := startPortFixture(t, b, "server")
	terminal, _ := startPortFixture(t, b, "shell")
	list, err := b.ListPortServices()
	mustOK(t, err)
	index := slices.IndexFunc(list, func(s portService) bool { return slices.Contains(s.Addresses, terminal) })
	if len(list) != 2 || index < 0 || list[index].Source != "terminal" || list[index].Project != "project" {
		t.Fatalf("terminal service lost after shell exit: %+v", list)
	}
	mustOK(t, b.StopPort(list[index].ID, netip.MustParseAddrPort(terminal).Port()))
	list, err = b.ListPortServices()
	mustOK(t, err)
	if len(list) != 1 || !slices.Contains(list[0].Addresses, codex) || list[0].Source != "codex" || len(b.ports.terminals) != 0 {
		t.Fatalf("expected only Codex to remain: %+v, jobs: %v", list, b.ports.terminals)
	}
	mustOK(t, b.StopPortService(list[0].ID))
}

// Two actual ConPTY shells, without an app-server connection. A stop must
// affect only the chosen listener and leave its shell available for input.
func TestTerminalPortServices(t *testing.T) {
	b := new(Board)
	defer b.ports.close()
	defer b.closeTerminals()
	t.Setenv("CODEPAW_PORT_FIXTURE", "terminal")
	projects := []string{t.TempDir(), t.TempDir()}
	var tabs []string
	for _, project := range projects {
		id, err := b.TerminalStart(project, 100, 16)
		mustOK(t, err)
		tabs = append(tabs, id)
	}
	command := "& '" + strings.ReplaceAll(os.Args[0], "'", "''") + "' '-test.run=^TestPortFixture$'\r"
	for _, id := range tabs {
		mustOK(t, b.TerminalWrite(id, command))
	}
	deadline := time.Now().Add(60 * time.Second)
	found := make(map[string]portService)
	for len(found) < len(tabs) && time.Now().Before(deadline) {
		list, err := b.ListPortServices()
		mustOK(t, err)
		for _, s := range list {
			if !strings.EqualFold(s.Executable, os.Args[0]) {
				continue
			}
			if s.Source != "terminal" || !slices.Contains(projects, s.Project) || len(s.Addresses) != 1 {
				t.Fatalf("unexpected terminal listener: %+v", s)
			}
			found[s.Project] = s
		}
		time.Sleep(100 * time.Millisecond)
	}
	if len(found) != len(tabs) {
		t.Fatalf("expected one listener per terminal: %v", found)
	}
	for i, project := range projects {
		s := found[project]
		port := netip.MustParseAddrPort(s.Addresses[0]).Port()
		if err := b.StopPort(s.ID, 0); !errors.Is(err, errPortChanged) {
			t.Fatal("accepted empty port", err)
		}
		if err := b.StopPort(s.ID, port^1); !errors.Is(err, errPortChanged) {
			t.Fatal("accepted a different port", err)
		}
		conn, err := net.DialTimeout("tcp", s.Addresses[0], time.Second)
		mustOK(t, err)
		conn.Close()
		mustOK(t, b.StopPort(s.ID, port))
		if conn, err := net.DialTimeout("tcp", s.Addresses[0], 200*time.Millisecond); err == nil {
			conn.Close()
			t.Fatal("listener survived stop")
		}
		if err := b.StopPort(s.ID, port); !errors.Is(err, errPortChanged) {
			t.Fatal("repeated stop accepted", err)
		}
		mustOK(t, b.TerminalWrite(tabs[i], "Set-Content -LiteralPath './still-here' -Value $PID\r"))
		ready := filepath.Join(project, "still-here")
		for end := time.Now().Add(12 * time.Second); ; time.Sleep(100 * time.Millisecond) {
			if _, err := os.Stat(ready); err == nil {
				break
			}
			if time.Now().After(end) {
				t.Fatal("terminal did not resume after stopping the listener")
			}
		}
	}
	b.closeTerminals()
	list, err := b.ListPortServices()
	if err != nil || len(list) != 0 || len(b.ports.terminals) != 0 {
		t.Fatalf("closed tabs retained jobs: %v, %v, %v", b.ports.terminals, list, err)
	}
}

func TestBrowserAddresses(t *testing.T) {
	binds := []netip.AddrPort{
		netip.MustParseAddrPort("0.0.0.0:5173"),
		netip.MustParseAddrPort("[::]:5173"),
		netip.MustParseAddrPort("[::]:8080"),
		netip.MustParseAddrPort("[::1]:8080"),
	}
	if got := browserAddresses(binds); !slices.Equal(got, []string{"127.0.0.1:5173", "[::1]:8080"}) {
		t.Fatal(got)
	}
}

// Exercise the PowerShell → npm → Vite process tree with a temporary project.
func TestTerminalVitePort(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_PORTS") != "1" {
		t.Skip("opt in to local Vite check")
	}
	dir := t.TempDir()
	vite, err := filepath.Abs("node_modules/vite/bin/vite.js")
	mustOK(t, err)
	reservation, err := net.Listen("tcp4", "127.0.0.1:0")
	mustOK(t, err)
	addr := reservation.Addr().String()
	port := netip.MustParseAddrPort(addr).Port()
	reservation.Close()
	script := fmt.Sprintf("node %q --host 127.0.0.1 --port %d --strictPort", filepath.ToSlash(vite), port)
	pkg, err := json.Marshal(map[string]any{"private": true, "scripts": map[string]string{"dev": script}})
	mustOK(t, err)
	mustOK(t, os.WriteFile(filepath.Join(dir, "package.json"), pkg, 0600))
	b := new(Board)
	defer b.ports.close()
	defer b.closeTerminals()
	id, err := b.TerminalStart(dir, 120, 20)
	mustOK(t, err)
	mustOK(t, b.TerminalWrite(id, "npm run dev\r"))
	for deadline := time.Now().Add(45 * time.Second); time.Now().Before(deadline); {
		time.Sleep(300 * time.Millisecond)
		list, err := b.ListPortServices()
		mustOK(t, err)
		for _, service := range list {
			if !slices.Contains(service.Addresses, addr) {
				continue
			}
			t.Log(service.Source, service.Project, service.Name, service.PID, addr)
			if service.Source != "terminal" || service.Project != dir || !strings.EqualFold(service.Name, "node.exe") {
				t.Fatalf("unexpected Vite service: %+v", service)
			}
			conn, err := net.DialTimeout("tcp", addr, time.Second)
			mustOK(t, err)
			conn.Close()
			mustOK(t, b.StopPort(service.ID, port))
			return
		}
	}
	t.Fatal("Vite listener was not detected")
}

// Exercise the real app-server command runner without sending a model request.
func TestPortCodexCommand(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_PORTS") != "1" {
		t.Skip("opt in to local Codex command check")
	}
	dir := t.TempDir()
	t.Setenv("CODEX_HOME", dir)
	b := new(Board)
	if err := b.Connect("auto", ""); err != nil {
		t.Fatal(err)
	}
	defer b.ports.close()
	defer b.rpc.stop()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	done := make(chan error, 1)
	var command struct {
		ExitCode int
		Stdout   string
	}
	go func() {
		res, err := b.rpc.call(ctx, "command/exec", object{
			"command":       []string{os.Args[0], "-test.run=^TestPortFixture$"},
			"cwd":           dir,
			"env":           object{"CODEPAW_PORT_FIXTURE": "hold"},
			"sandboxPolicy": object{"type": "workspaceWrite"},
		})
		if err == nil {
			err = json.Unmarshal(res, &command)
		}
		done <- err
	}()
	for {
		select {
		case err := <-done:
			t.Fatal("command ended before its port was found", err)
		case <-time.After(100 * time.Millisecond):
		}
		list, err := b.ListPortServices()
		if err != nil {
			t.Fatal(err)
		}
		for _, service := range list {
			if !strings.EqualFold(service.Executable, os.Args[0]) {
				continue
			}
			t.Log(service.Name, service.PID, service.Addresses)
			if err := b.StopPortService(service.ID); err != nil {
				t.Fatal(err)
			}
			if err := <-done; err != nil {
				t.Fatal(err)
			}
			if command.ExitCode != 1 || !slices.Contains(service.Addresses, strings.TrimSpace(command.Stdout)) {
				t.Fatalf("unexpected command result: %+v", command)
			}
			return
		}
	}
}

// A separate PowerShell can exit before the first toolbar poll.
func TestPortCodexBackground(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_PORTS") != "1" {
		t.Skip("opt in to local Codex command check")
	}
	dir := t.TempDir()
	t.Setenv("CODEX_HOME", dir)
	b := new(Board)
	if err := b.Connect("auto", ""); err != nil {
		t.Fatal(err)
	}
	defer b.ports.close()
	defer b.rpc.stop()
	script := `$ErrorActionPreference = 'Stop'
$nodePath = (& node -p 'process.execPath')
$serverCode = "const s = require('http').createServer((req,res)=>res.end('OK')); s.listen(0,'127.0.0.1',()=>require('fs').writeFileSync('test-port.txt',String(s.address().port)));setTimeout(()=>process.exit(),30000)"
$p = Start-Process -FilePath $nodePath -ArgumentList ('-e "' + $serverCode + '"') -WorkingDirectory $PWD -WindowStyle Hidden -PassThru
for ($i=0; $i -lt 60 -and !(Test-Path -LiteralPath 'test-port.txt'); $i++){Start-Sleep -Milliseconds 100}
Write-Output "$($p.Id) $(Get-Content -LiteralPath 'test-port.txt')"`
	ctx, cancel := context.WithTimeout(context.Background(), 55*time.Second)
	defer cancel()
	var res struct {
		ExitCode       int
		Stdout, Stderr string
	}
	data, err := b.rpc.call(ctx, "command/exec", object{
		"command":       []string{"powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script},
		"cwd":           dir,
		"timeoutMs":     45000,
		"sandboxPolicy": object{"type": "dangerFullAccess"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &res); err != nil {
		t.Fatal(err)
	}
	var pid uint32
	var port uint16
	if _, err := fmt.Sscan(res.Stdout, &pid, &port); err != nil || res.ExitCode != 0 {
		t.Fatalf("could not start test service: %+v", res)
	}
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	t.Log(pid, addr)
	conn, err := net.DialTimeout("tcp", addr, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	conn.Close()
	list, err := b.ListPortServices()
	for _, s := range list {
		if s.PID == pid && slices.Contains(s.Addresses, addr) {
			if err := b.StopPortService(s.ID); err != nil {
				t.Fatal(err)
			}
			return
		}
	}
	t.Fatalf("lost live background listener: %v, %v", list, err)
}
