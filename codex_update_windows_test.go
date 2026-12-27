package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func TestCodexPackageIdentity(t *testing.T) {
	for _, name := range []string{
		"OpenAI.Codex_26.1218.5643.0_arm64__2p2nqsd0c76g0",
		"OpenAI.Codex_26.1218.5643.0_x64_zh-cn_2p2nqsd0c76g0",
		"OpenAI.Codex_26.1218.5643.0_x64__other",
		"OpenAI.Other_26.1218.5643.0_x64__2p2nqsd0c76g0",
		"OpenAI.Codex_bad_x64__2p2nqsd0c76g0",
		"",
	} {
		if codexDesktopVersion(name) != "" {
			t.Fatalf("accepted %q", name)
		}
	}
	if v := codexDesktopVersion("OpenAI.Codex_26.1218.5643.0_x64__2p2nqsd0c76g0"); v != "26.1218.5643.0" {
		t.Fatal(v)
	}
}

func TestCodexLocalPackage(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_CODEX_UPDATE") != "1" {
		t.Skip("requires the Windows desktop package")
	}
	start := time.Now()
	pkg, err := installedCodex(t.Context())
	mustOK(t, err)
	t.Logf("Local package %s read in %v", pkg.Version, time.Since(start))
	if pkg.Version == "" || !filepath.IsAbs(pkg.InstallLocation) {
		t.Fatal(pkg)
	}
	if _, err := os.Stat(filepath.Join(pkg.InstallLocation, "app", "resources", "codex.exe")); err != nil {
		t.Fatal(err)
	}
	processes, err := pkg.desktopProcesses()
	mustOK(t, err)
	t.Logf("Desktop instances: %d, processes: %d", len(codexRoots(processes)), len(processes))
}

func TestCodexUpdateLiveCheck(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_CODEX_UPDATE") != "1" {
		t.Skip("requires the Windows desktop package and OpenAI CDN")
	}
	b := new(Board)
	r, err := b.CheckCodexUpdate(t.Context(), "auto", "")
	if err != nil || r.Current == "" {
		t.Fatal(r, err)
	}
	t.Logf("Desktop %s, upgrade %s (%d bytes)", r.Current, r.Latest, r.Size)
	pkg, err := installedCodex(t.Context())
	mustOK(t, err)
	cli, err := pkg.runtime("", t.TempDir())
	mustOK(t, err)
	cmd := exec.CommandContext(t.Context(), cli, "--version")
	hideConsole(cmd)
	version, err := cmd.Output()
	mustOK(t, err)
	if !strings.HasPrefix(string(version), "codex-cli ") {
		t.Fatalf("unexpected CLI output %s", version)
	}
	t.Logf("Staged CLI: %s", version)
}

func TestCodexInstallGuards(t *testing.T) {
	b := new(Board)
	u := &b.updater.codex
	install := func(v string) error {
		_, err := b.InstallCodexUpdate(t.Context(), v, "auto", "")
		return err
	}
	if install("1.2.3.4") == nil {
		t.Fatal("install without check")
	}
	u.available = codexRelease{Current: "1.0.0.0", Latest: "1.2.3.4"}
	if install("2.0.0.0") == nil {
		t.Fatal("wrong version accepted")
	}
	u.request.Lock()
	if _, err := b.CheckCodexUpdate(t.Context(), "auto", ""); err == nil || install("1.2.3.4") == nil {
		t.Fatal("concurrent update")
	}
	u.request.Unlock()
	b.tray.unfinished.Store(1)
	if err := install("1.2.3.4"); err == nil || err.Error() != "请等待任务和审批结束后再更新 Codex" {
		t.Fatal(err)
	}
}

func TestCodexRestartCodePawOnly(t *testing.T) {
	u := new(appUpdater)
	calls := 0
	relaunch := func(args ...string) {
		calls++
		if len(args) != 0 {
			t.Fatal("expected normal CodePaw relaunch")
		}
	}
	if u.restart(relaunch) == nil || calls != 0 {
		t.Fatal("restart before successful install")
	}
	u.codexReady = true
	mustOK(t, u.restart(relaunch))
	mustOK(t, u.restart(relaunch))
	if calls != 1 {
		t.Fatal("expected one relaunch with only a Codex update")
	}
	u.restarting.Store(false) // OnQuitCanceled
	mustOK(t, u.restart(relaunch))
	if calls != 2 {
		t.Fatal("manual restart unavailable after deferring")
	}
}

func TestCodexCloseConsent(t *testing.T) {
	b := new(Board)
	u := &b.updater.codex
	first := codexProcess{pid: 11, parent: 1, born: 10}
	helper := codexProcess{pid: 12, parent: 11, born: 12}
	second := codexProcess{pid: 44, parent: 2, born: 13}
	var running []codexProcess
	scan := func() ([]codexProcess, error) { return running, nil }
	prompts := 0
	show := func(p codexClosePrompt) error {
		prompts++
		if p.ID == "" || p.Processes != len(running) || len(p.Instances) != len(codexRoots(running)) {
			t.Fatal(p)
		}
		if prompts == 1 && (len(p.Instances) != 2 || p.Instances[0] != 11 || p.Instances[1] != 44) {
			t.Fatal("helper counted as separate instance", p)
		}
		if b.ConfirmCodexClose("wrong") == nil {
			t.Fatal("accepted another request")
		}
		mustOK(t, b.ConfirmCodexClose(p.ID))
		if b.ConfirmCodexClose(p.ID) == nil {
			t.Fatal("accepted replay")
		}
		return nil
	}
	run := func(previous []codexProcess, count int) []codexProcess {
		got, err := u.confirmInstances(t.Context(), previous, scan, show)
		mustOK(t, err)
		if prompts != count {
			t.Fatalf("got %d prompts, want %d", prompts, count)
		}
		return got
	}
	approved := run(nil, 0)
	running = []codexProcess{second, helper, first}
	approved = run(approved, 1)
	if !slices.Equal(approved, running) {
		t.Fatal("missing a confirmed helper")
	}
	running = []codexProcess{first, helper}
	approved = run(approved, 1)
	first.born = 99
	running = []codexProcess{first}
	approved = run(approved, 2)
	running = nil
	if len(run(approved, 2)) != 0 {
		t.Fatal("kept permission when no instances remain")
	}
	running = []codexProcess{second}
	run(nil, 3)
}

func TestCodexInstallDoesNotRestartDesktop(t *testing.T) {
	if !strings.HasSuffix(codexInstallScript, "Add-AppxPackage -Path $env:CODEPAW_MSIX") ||
		!strings.Contains(codexInstallScript, codexFamily) ||
		strings.Contains(strings.ToLower(codexInstallScript), "-force") ||
		strings.Contains(strings.ToLower(codexInstallScript), "start-process") {
		t.Fatal("installer must not close or launch apps")
	}
	// Run the exact PowerShell branches without loading Appx or installing
	// anything. A desktop started during PowerShell startup must block install.
	const mock = `
		function Get-AppxPackage { @{
			PackageFamilyName = '` + codexFamily + `'; Architecture = 'X64'; Version = $env:CODEPAW_CURRENT
			SignatureKind = 'Store'; InstallLocation = 'C:\MockCodex'
		} }
		function Get-Process { [PSCustomObject]@{Path = $env:CODEPAW_MOCK_IMAGE} }
		function Add-AppxPackage {
			if ($args.Count -ne 2 -or $args[0] -ne '-Path' -or $args[1] -ne 'mock.msix') { exit 3 }
			exit 0
		}
	`
	for image, expected := range map[string]int{
		`C:\MockCodex\app\ChatGPT.exe`: 2, `C:\MockCodex\app\Codex.exe`: 2,
		`C:\MockCodex\app\resources\codex.exe`: 0, `C:\Other\ChatGPT.exe`: 0,
	} {
		cmd := exec.CommandContext(t.Context(), "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", mock+codexInstallScript)
		cmd.Env = append(os.Environ(), "CODEPAW_CURRENT=1.0.0.0", "CODEPAW_MSIX=mock.msix", "CODEPAW_MOCK_IMAGE="+image)
		hideConsole(cmd)
		out, err := cmd.CombinedOutput()
		if cmd.ProcessState == nil || cmd.ProcessState.ExitCode() != expected {
			t.Fatalf("image %s: want exit %d, got %v (%v): %s", image, expected, cmd.ProcessState, err, out)
		}
	}
}

func TestCodexCancelClose(t *testing.T) {
	b := new(Board)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var id string
	_, err := b.updater.codex.confirmInstances(ctx, nil, func() ([]codexProcess, error) {
		return []codexProcess{{pid: 11, born: 1}}, nil
	}, func(p codexClosePrompt) error {
		id = p.ID
		cancel()
		return nil
	})
	if !errors.Is(err, context.Canceled) || id == "" || b.ConfirmCodexClose(id) == nil {
		t.Fatal("cancelled request retained approval", err)
	}
}

func TestCodexCloseDesktop(t *testing.T) {
	// Use temporary copies of this test binary, never the real desktop app.
	if os.Getenv("CODEPAW_DESKTOP_FIXTURE") == "1" {
		time.Sleep(time.Minute)
		return
	}
	pkg := codexPackage{InstallLocation: t.TempDir()}
	testExe, err := os.Executable()
	mustOK(t, err)
	start := func(rel string) codexProcess {
		path := filepath.Join(pkg.InstallLocation, rel)
		mustOK(t, os.MkdirAll(filepath.Dir(path), 0700))
		mustOK(t, copyCodexFile(testExe, path))
		cmd := exec.CommandContext(t.Context(), path, "-test.run=^TestCodexCloseDesktop$")
		cmd.Env = append(os.Environ(), "CODEPAW_DESKTOP_FIXTURE=1")
		hideConsole(cmd)
		mustOK(t, cmd.Start())
		t.Cleanup(func() {
			_ = cmd.Process.Kill()
			_ = cmd.Wait()
		})
		p := codexProcess{pid: uint32(cmd.Process.Pid), parent: uint32(os.Getpid())}
		mustOK(t, cmd.Process.WithHandle(func(h uintptr) {
			p.born, err = processBirth(windows.Handle(h))
		}))
		mustOK(t, err)
		return p
	}
	alive := func(p codexProcess) bool {
		h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, p.pid)
		if err != nil {
			return false
		}
		defer windows.CloseHandle(h)
		state, err := windows.WaitForSingleObject(h, 0)
		mustOK(t, err)
		return state == uint32(windows.WAIT_TIMEOUT)
	}
	app := start("app/ChatGPT.exe")
	cli := start("app/resources/codex.exe")
	other := start("another/ChatGPT.exe")
	approved, err := pkg.desktopProcesses()
	mustOK(t, err)
	if !slices.Equal(approved, []codexProcess{app}) {
		t.Fatal("unexpected scan", approved)
	}
	stale := app
	stale.born--
	for _, invalid := range [][]codexProcess{{stale}, {app, cli}, {app, other}, nil} {
		if pkg.closeDesktop(t.Context(), invalid) == nil || !alive(app) || !alive(cli) || !alive(other) {
			t.Fatal("invalid snapshot closed a process or allowed installation")
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if !errors.Is(pkg.closeDesktop(ctx, approved), context.Canceled) || !alive(app) {
		t.Fatal("ignored cancellation")
	}
	late := start("app/Codex.exe")
	if pkg.closeDesktop(t.Context(), approved) == nil || alive(app) || !alive(late) {
		t.Fatal("late instance was terminated or allowed installation")
	}
	mustOK(t, pkg.closeDesktop(t.Context(), []codexProcess{late}))
	if alive(late) || !alive(cli) || !alive(other) {
		t.Fatal("closed processes outside the confirmed desktop")
	}
}

func TestCodexRuntime(t *testing.T) {
	root := t.TempDir()
	pkg := codexPackage{Version: "26.1218.6710.0", InstallLocation: filepath.Join(root, "package")}
	src := filepath.Join(pkg.InstallLocation, "app", "resources")
	cache := filepath.Join(root, "cache")
	old := filepath.Join(root, "old", "codex.exe")
	mustOK(t, os.MkdirAll(src, 0700))
	mustOK(t, os.MkdirAll(filepath.Dir(old), 0700))
	mustOK(t, os.WriteFile(old, []byte("old"), 0600))
	for _, name := range codexFiles {
		mustOK(t, os.WriteFile(filepath.Join(src, name), []byte(name), 0600))
	}
	cli, err := pkg.runtime(old, cache)
	mustOK(t, err)
	if cli != filepath.Join(cache, pkg.Version, "codex.exe") {
		t.Fatal(cli)
	}
	for _, name := range codexFiles {
		data, err := os.ReadFile(filepath.Join(filepath.Dir(cli), name))
		if err != nil || string(data) != name {
			t.Fatal(name, err)
		}
	}
	again, err := pkg.runtime(old, cache)
	if err != nil || again != cli {
		t.Fatal("reuse", again, err)
	}
	if data, _ := os.ReadFile(old); string(data) != "old" {
		t.Fatal("overwrote desktop cache")
	}
	got, err := pkg.runtime(cli, filepath.Join(root, "unused"))
	if err != nil || got != cli {
		t.Fatal("should prefer up-to-date desktop copy", got, err)
	}
}

func TestCodexPrepareKeepsRunningVersion(t *testing.T) {
	local := t.TempDir()
	t.Setenv("LOCALAPPDATA", t.TempDir())
	original := runtimeWorkspace
	runtimeWorkspace = filepath.Join(local, "自定义工作目录")
	t.Cleanup(func() { runtimeWorkspace = original })
	root, err := codexRuntimeDir()
	mustOK(t, err)
	if root != filepath.Join(runtimeWorkspace, "codex-runtime") {
		t.Fatal("expected isolated cache")
	}
	pkg := codexPackage{Version: "2.0.0.0", InstallLocation: filepath.Join(local, "package")}
	source := filepath.Join(pkg.InstallLocation, "app", "resources")
	old := filepath.Join(root, "1.0.0.0")
	mustOK(t, os.MkdirAll(source, 0700))
	mustOK(t, os.MkdirAll(old, 0700))
	for _, name := range codexFiles {
		mustOK(t, os.WriteFile(filepath.Join(old, name), []byte("running"), 0600))
	}
	previous := desktopRuntime.path
	defer func() { desktopRuntime.path = previous }()
	pinned := filepath.Join(old, "codex.exe")
	desktopRuntime.path = pinned
	if pkg.prepareNextRuntime() == nil || desktopRuntime.path != pinned {
		t.Fatal("a missing component should leave the current version pinned")
	}
	for _, name := range codexFiles {
		mustOK(t, os.WriteFile(filepath.Join(source, name), []byte("updated"), 0600))
	}
	mustOK(t, pkg.prepareNextRuntime())
	path, err := desktopCodex("")
	mustOK(t, err)
	if path != pinned {
		t.Fatal("switched a running session")
	}
	for _, name := range codexFiles {
		for version, want := range map[string]string{"1.0.0.0": "running", pkg.Version: "updated"} {
			data, err := os.ReadFile(filepath.Join(root, version, name))
			if err != nil || string(data) != want {
				t.Fatalf("%s %s: %s %v", version, name, data, err)
			}
		}
	}
}
