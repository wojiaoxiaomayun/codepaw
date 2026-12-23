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
	time.AfterFunc(30*time.Second, func() { os.Exit(2) })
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
	if role == "hold" {
		time.Sleep(15 * time.Second)
		return
	}
	var signal [1]byte
	if _, err := os.Stdin.Read(signal[:]); err != nil {
		return
	}
	if role == "server" || role == "tree" {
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
	if err := b.ports.attach(cmd.Process); err != nil {
		t.Fatal(err)
	}
	if role == "tree" {
		windows.CloseHandle(b.ports.job)
		b.ports.job = 0
		b.ports.jobErr = windows.ERROR_ACCESS_DENIED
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
	if err := a.StopPortService(remaining.ID); err != nil {
		t.Fatal(err)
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
		t.Fatal("closing the tracker should not stop services", err)
	}
	conn.Close()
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
