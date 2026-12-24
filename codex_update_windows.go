package main

import (
	"context"
	"crypto/rand"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"time"

	"github.com/egoist/mygo"
	"golang.org/x/sys/windows"
)

type codexPackage struct {
	Version         string
	InstallLocation string
}

type codexClosePrompt struct {
	ID        string   `json:"id"`
	Instances []uint32 `json:"instances"`
	Processes int      `json:"processes"`
}

var requestCodexClose = mygo.NewEvent[codexClosePrompt]("codex-update-close")

// The only approval the WebView can send is for a pending installation.
// It cannot supply a process ID, a path, or a persistent shutdown preference.
func (b *Board) ConfirmCodexClose(id string) error {
	pending := &b.updater.codex.closeRequest
	req := pending.Load()
	if req == nil || req.id != id || !pending.CompareAndSwap(req, nil) {
		return errors.New("本次关闭确认已失效，请重新更新")
	}
	close(req.approved)
	return nil
}

// Keep the original install request (and any verified download) alive during
// confirmation. Cancelling it or closing the WebView revokes the prompt.
func (u *codexUpdater) confirmInstances(ctx context.Context, approved []codexProcess,
	scan func() ([]codexProcess, error), show func(codexClosePrompt) error) ([]codexProcess, error) {
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		processes, err := scan()
		if err != nil {
			return nil, err
		}
		roots := codexRoots(processes)
		if len(processes) != 0 && len(roots) == 0 {
			return nil, errors.New("无法确认 ChatGPT 实例，请重试")
		}
		// Closing some instances is fine. New instances, including reused
		// PIDs with different creation times, need a new confirmation.
		if !slices.ContainsFunc(roots, func(p codexProcess) bool { return !slices.Contains(approved, p) }) {
			// The approval covers these instances and their desktop helpers.
			// Never discover additional targets while closing them.
			return processes, nil
		}
		req := &codexCloseRequest{id: rand.Text(), approved: make(chan struct{})}
		prompt := codexClosePrompt{ID: req.id, Processes: len(processes)}
		for _, p := range roots {
			prompt.Instances = append(prompt.Instances, p.pid)
		}
		slices.Sort(prompt.Instances)
		u.closeRequest.Store(req)
		if err := show(prompt); err != nil {
			u.closeRequest.CompareAndSwap(req, nil)
			return nil, err
		}
		select {
		case <-req.approved:
			approved = roots
		case <-ctx.Done():
			u.closeRequest.CompareAndSwap(req, nil)
			return nil, ctx.Err()
		case <-time.After(5 * time.Minute):
			u.closeRequest.CompareAndSwap(req, nil)
			return nil, errors.New("等待关闭确认超时，已取消更新")
		}
	}
}

// Do not let AppX shut down the desktop: Windows may restore it without the
// user's launcher arguments. Check for a late launch while Appx was loading.
const codexInstallScript = `
		$ErrorActionPreference = 'Stop'
		$ProgressPreference = 'SilentlyContinue'
		$p = Get-AppxPackage -Name OpenAI.Codex
		if (!$p -or $p.PackageFamilyName -ne '` + codexFamily + `' -or $p.Architecture -ne 'X64' -or
			$p.SignatureKind -ne 'Store' -or $p.IsDevelopmentMode -or $p.Version -ne $env:CODEPAW_CURRENT) { exit 1 }
		$desktop = @((Join-Path $p.InstallLocation 'app\ChatGPT.exe'), (Join-Path $p.InstallLocation 'app\Codex.exe'))
		if (Get-Process -Name ChatGPT,Codex -ErrorAction SilentlyContinue | Where-Object { $_.Path -in $desktop }) { exit 2 }
		Add-AppxPackage -Path $env:CODEPAW_MSIX`

func installCodexPackage(ctx context.Context, current, file string) error {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return err
	}
	exe := filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe")
	cmd := exec.CommandContext(ctx, exe, "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", codexInstallScript)
	cmd.Dir = system
	cmd.Env = append(codexEnv(), "PSModulePath="+filepath.Join(filepath.Dir(exe), "Modules"),
		"CODEPAW_CURRENT="+current, "CODEPAW_MSIX="+file)
	hideConsole(cmd)
	return cmd.Run()
}

func (b *Board) CheckCodexUpdate(ctx context.Context, mode, address string) (codexRelease, error) {
	u := &b.updater.codex
	if !u.request.TryLock() {
		return codexRelease{}, errors.New("Codex 更新正在进行")
	}
	defer u.request.Unlock()
	u.available = codexRelease{}
	proxy, err := parseProxy(mode, address)
	if err != nil {
		return codexRelease{}, err
	}
	pkg, err := installedCodex(ctx)
	if err != nil || pkg.Version == "" {
		return codexRelease{}, err
	}
	transport := proxy.transport()
	defer transport.CloseIdleConnections()
	return u.check(ctx, transport, pkg.Version)
}

func (b *Board) InstallCodexUpdate(ctx context.Context, expected, mode, address string) (string, error) {
	u := &b.updater.codex
	if !u.request.TryLock() {
		return "", errors.New("Codex 更新正在进行")
	}
	defer u.request.Unlock()
	r := u.available
	if !r.newer() || r.Latest != expected {
		return "", errors.New("请重新检查 Codex 更新")
	}
	proxy, err := parseProxy(mode, address)
	if err != nil {
		return "", err
	}
	if busy, _ := b.workload(); busy > 0 {
		return "", errors.New("请等待任务和审批结束后再更新 Codex")
	}
	pkg, err := installedCodex(ctx)
	if err != nil {
		return "", err
	}
	if pkg.Version != r.Current {
		return "", errors.New("本机 Codex 已变化，请重新检查")
	}
	approved, err := u.confirmInstances(ctx, nil, pkg.desktopProcesses, requestCodexClose.Broadcast)
	if err != nil {
		return "", err
	}
	if busy, _ := b.workload(); busy > 0 {
		return "", errors.New("请等待任务和审批结束后再更新 Codex")
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Minute)
	defer cancel()
	transport := proxy.transport()
	defer transport.CloseIdleConnections()
	f, err := os.CreateTemp("", "codepaw-codex-*.msix")
	if err != nil {
		return "", errors.New("无法创建 Codex 临时安装包")
	}
	defer os.Remove(f.Name())
	if err := r.download(ctx, transport, f, func(p int) { _ = codexProgress.Broadcast(p) }); err != nil {
		return "", err
	}
	if ctx.Err() != nil {
		return "", errors.New("Codex 下载已取消")
	}
	// The application may have been opened or restarted during the download.
	active, err := u.confirmInstances(ctx, approved, pkg.desktopProcesses, requestCodexClose.Broadcast)
	if err != nil {
		return "", err
	}
	if busy, _ := b.workload(); busy > 0 {
		return "", errors.New("任务或审批尚未结束，已取消安装，请稍后重试")
	}
	current, err := installedCodex(ctx)
	if err != nil {
		return "", err
	}
	if current != pkg {
		return "", errors.New("本机 Codex 已变化，请重新检查")
	}
	if err := pkg.closeDesktop(ctx, active); err != nil {
		return "", err
	}
	if err := installCodexPackage(ctx, r.Current, f.Name()); err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) && exit.ExitCode() == 2 {
			return "", errors.New("安装前检测到 ChatGPT 已重新打开，已取消更新，请重试")
		}
		return "", errors.New("Windows 未能安装更新，请退出 ChatGPT 桌面版后重试，或通过 Microsoft Store 更新")
	}
	pkg, err = installedCodex(ctx)
	if err != nil || pkg.Version != r.Latest {
		return "", errors.New("未能确认安装结果，请重新检查 Codex 版本")
	}
	u.available = codexRelease{}
	if err := pkg.prepareNextRuntime(); err != nil {
		return "桌面版已更新，CodePaw 仍使用原组件。请检查磁盘空间和文件权限后再重启 CodePaw。", nil
	}
	b.updater.swap.Lock()
	b.updater.codexReady = true
	b.updater.swap.Unlock()
	return "", nil
}

func (b *Board) OpenCodexStore() error {
	return mygo.Shell.OpenExternal("https://apps.microsoft.com/detail/9plm9xgg6vks")
}
