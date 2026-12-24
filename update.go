package main

import (
	"context"
	"crypto/sha256"
	"debug/pe"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"codepaw/internal/version"
	"github.com/egoist/mygo"
)

//go:embed package.json
var packageInfo []byte
var appVersion = version.FromPackage(packageInfo)

const (
	releasesURL   = "https://github.com/wojiaoxiaomayun/codepaw/releases"
	manifestURL   = releasesURL + "/latest/download/CodePaw-windows-amd64.json"
	maxUpdateSize = 128 << 20
)

type releaseManifest struct {
	Version string `json:"version"`
	Size    int64  `json:"size"`
	SHA256  string `json:"sha256"`
}

type appUpdater struct {
	codex    codexUpdater
	client   *http.Client
	proxy    networkProxy
	exe      string
	original os.FileInfo

	// Never hold the shutdown lock during a network request.
	request    sync.Mutex
	available  *releaseManifest
	swap       sync.Mutex
	closed     bool
	installed  string
	codexReady bool
	restarting atomic.Bool
}

func (u *appUpdater) init() {
	u.client = &http.Client{Transport: u.proxy.transport(), CheckRedirect: releaseRedirect}
	if runtime.GOOS != "windows" || runtime.GOARCH != "amd64" {
		return
	}
	exe, err := os.Executable()
	if err != nil || !strings.EqualFold(filepath.Ext(exe), ".exe") {
		return
	}
	f, err := os.Open(exe)
	if err != nil {
		return
	}
	defer f.Close()
	u.exe = exe
	u.original, _ = f.Stat()
}

func (u *appUpdater) shutdown() {
	u.swap.Lock()
	u.closed = true
	u.swap.Unlock()
}

func releaseRedirect(req *http.Request, via []*http.Request) error {
	if len(via) < 5 && req.URL.Scheme == "https" && req.URL.User == nil {
		switch req.URL.Host {
		case "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com", "github-releases.githubusercontent.com":
			return nil
		}
	}
	return errors.New("无效的 GitHub 下载重定向")
}

func (u *appUpdater) get(ctx context.Context, url string) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", displayName+"/"+appVersion.String())
	req.Header.Set("Cache-Control", "no-cache")
	res, err := u.client.Do(req)
	if err != nil {
		// Signed asset redirects may contain short-lived query credentials.
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, errors.New("连接 GitHub 超时，请稍后重试")
		}
		return nil, errors.New("无法连接 GitHub，请检查网络后重试")
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		if res.StatusCode == http.StatusNotFound {
			return nil, errors.New("未找到可用的 GitHub 发布文件")
		}
		return nil, fmt.Errorf("获取 GitHub 发布文件失败（HTTP %d）", res.StatusCode)
	}
	return res.Body, nil
}

func (u *appUpdater) latest(ctx context.Context) (*releaseManifest, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	body, err := u.get(ctx, manifestURL)
	if err != nil {
		return nil, err
	}
	defer body.Close()
	data, err := io.ReadAll(io.LimitReader(body, 4097))
	var m releaseManifest
	if err != nil || len(data) > 4096 || json.Unmarshal(data, &m) != nil {
		return nil, errors.New("GitHub 更新清单无法读取")
	}
	latest, err := version.Parse(m.Version)
	digest, digestErr := hex.DecodeString(m.SHA256)
	if err != nil || digestErr != nil || len(digest) != sha256.Size || m.Size <= 0 || m.Size > maxUpdateSize {
		return nil, errors.New("GitHub 更新清单无效")
	}
	if !latest.NewerThan(appVersion) {
		return nil, nil
	}
	return &m, nil
}

// Called under request. Startup checks can precede Board.Connect, and an
// active Codex turn may still be using the previously saved proxy.
func (u *appUpdater) useProxy(mode, address string) error {
	proxy, err := parseProxy(mode, address)
	if err != nil {
		return err
	}
	if proxy != u.proxy {
		u.client.CloseIdleConnections()
		u.client = &http.Client{Transport: proxy.transport(), CheckRedirect: releaseRedirect}
		u.proxy = proxy
	}
	return nil
}

// The webview cannot choose the release URL, file path or hash.
func (b *Board) CheckUpdate(ctx context.Context, mode, address string) (string, error) {
	u := &b.updater
	if !u.request.TryLock() {
		return "", errors.New("正在更新，请稍候")
	}
	defer u.request.Unlock()
	if u.installed != "" {
		return u.installed, nil
	}
	if err := u.useProxy(mode, address); err != nil {
		return "", err
	}
	m, err := u.latest(ctx)
	if err != nil {
		return "", err
	}
	u.available = m
	if m == nil {
		return "", nil
	}
	return m.Version, nil
}

func (b *Board) InstallUpdate(ctx context.Context, expected, mode, address string) error {
	u := &b.updater
	if !u.request.TryLock() {
		return errors.New("正在更新，请稍候")
	}
	defer u.request.Unlock()
	if u.installed != "" && u.installed == expected {
		return nil
	}
	m := u.available
	if m == nil || m.Version != expected || u.installed != "" {
		return errors.New("版本已变化，请重新检查更新")
	}
	if u.original == nil {
		return errors.New("仅支持 Windows x64 版本原地更新")
	}
	if err := u.useProxy(mode, address); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	// Pin to the version we checked even if a newer release appears in the meantime.
	body, err := u.get(ctx, releasesURL+"/download/v"+m.Version+"/CodePaw.exe")
	if err != nil {
		return err
	}
	defer body.Close()
	f, err := os.CreateTemp(filepath.Dir(u.exe), ".codepaw-update-*.tmp")
	if err != nil {
		return errors.New("无法写入安装目录，请从 GitHub 发布页下载 CodePaw-Setup.exe 并覆盖安装")
	}
	defer os.Remove(f.Name())
	if err := verifyDownload(f, body, m); err != nil {
		return err
	}
	u.swap.Lock()
	defer u.swap.Unlock()
	if u.closed || ctx.Err() != nil {
		return errors.New("更新已取消")
	}
	current, err := os.Lstat(u.exe)
	if err != nil || !os.SameFile(current, u.original) || !current.Mode().IsRegular() {
		return errors.New("当前程序文件已变化，请重启后再检查更新")
	}
	// Windows allows renaming a running executable. Keep one backup next to
	// the original path and let the current instance finish normally.
	backup := u.exe + ".codepaw.bak"
	if err := os.Rename(u.exe, backup); err != nil {
		return errors.New("无法备份当前程序，请检查目录权限或文件占用")
	}
	if err := os.Rename(f.Name(), u.exe); err != nil {
		if restore := os.Rename(backup, u.exe); restore != nil {
			return fmt.Errorf("更新未完成，请将 %s 改回原文件名", filepath.Base(backup))
		}
		return errors.New("无法安装更新，已恢复原版本")
	}
	u.installed = m.Version
	return nil
}

func verifyDownload(f *os.File, body io.Reader, m *releaseManifest) error {
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(body, m.Size+1))
	if err != nil || n != m.Size || !strings.EqualFold(hex.EncodeToString(h.Sum(nil)), m.SHA256) {
		return errors.New("下载不完整或 SHA-256 校验失败，已放弃更新")
	}
	image, err := pe.NewFile(f)
	if err != nil || image.Machine != pe.IMAGE_FILE_MACHINE_AMD64 || image.Characteristics&pe.IMAGE_FILE_DLL != 0 {
		return errors.New("下载内容不是 Windows x64 程序")
	}
	if err := f.Sync(); err != nil {
		return errors.New("更新写入失败，请检查磁盘空间")
	}
	return nil
}

func (b *Board) RestartForUpdate() error {
	return b.updater.restart(mygo.App.Relaunch)
}

func (u *appUpdater) restart(relaunch func(...string)) error {
	u.swap.Lock()
	ready := (u.installed != "" || u.codexReady) && !u.closed
	u.swap.Unlock()
	if !ready {
		return errors.New("请先下载更新")
	}
	// Relaunch runs the normal window close handlers. Let the user decide
	// there, with the workload at close time, and never ask twice.
	if u.restarting.CompareAndSwap(false, true) {
		relaunch()
	}
	return nil
}

func (b *Board) OpenReleases() error {
	return mygo.Shell.OpenExternal(releasesURL)
}
