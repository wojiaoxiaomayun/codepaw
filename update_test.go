package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"

	"codepaw/internal/version"
	"github.com/egoist/mygo"
)

type updateTransport func(*http.Request) (*http.Response, error)

func (fn updateTransport) RoundTrip(r *http.Request) (*http.Response, error) { return fn(r) }

func mockUpdates(t *testing.T, b *Board, m *releaseManifest, payload []byte) {
	t.Helper()
	b.updater.init()
	b.updater.client.Transport = updateTransport(func(r *http.Request) (*http.Response, error) {
		if got := r.UserAgent(); got != "CodePaw/"+appVersion.String() {
			t.Fatalf("unexpected updater user agent %q", got)
		}
		const releases = "https://github.com/wojiaoxiaomayun/codepaw/releases"
		var data []byte
		switch r.URL.String() {
		case releases + "/latest/download/CodePaw-windows-amd64.json":
			data, _ = json.Marshal(m)
		case releases + "/download/v" + m.Version + "/CodePaw.exe":
			data = payload
		default:
			t.Fatalf("unexpected URL %v", r.URL)
		}
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(bytes.NewReader(data))}, nil
	})
}

func TestUpdateVersion(t *testing.T) {
	for _, s := range []string{"", "v1.0.0", "1.2", "01.0.0", "1.0.0-beta", "1.2.65536", "../2.0.0"} {
		if _, err := version.Parse(s); err == nil {
			t.Fatalf("accepted %q", s)
		}
	}
	newer, _ := version.Parse("1.10.0")
	if !newer.NewerThan(version.Version{1, 9, 99}) || newer.NewerThan(newer) {
		t.Fatal("numeric comparison")
	}
	b := &Board{}
	m := &releaseManifest{Version: appVersion.String(), Size: 20, SHA256: strings.Repeat("0", 64)}
	mockUpdates(t, b, m, nil)
	for _, s := range []string{"0.0.0", appVersion.String()} {
		m.Version = s
		if got, err := b.CheckUpdate(t.Context(), "auto", ""); err != nil || got != "" {
			t.Fatal(got, err)
		}
	}
	m.Version = "65535.0.0"
	m.Size = maxUpdateSize + 1
	if _, err := b.CheckUpdate(t.Context(), "auto", ""); err == nil {
		t.Fatal("oversized exe")
	}
	m.Size = 1
	m.SHA256 = "invalid"
	if _, err := b.CheckUpdate(t.Context(), "auto", ""); err == nil {
		t.Fatal("invalid SHA-256")
	}
	for _, url := range []string{"http://github.com/bad", "https://github.com.example.org/bad", "https://github.com@localhost/bad"} {
		req, _ := http.NewRequest("GET", url, nil)
		if releaseRedirect(req, nil) == nil {
			t.Fatal("unsafe redirect", url)
		}
	}
	if err := b.InstallUpdate(t.Context(), "65535.0.0", "auto", ""); err == nil {
		t.Fatal("install without verified manifest")
	}
	if err := b.RestartForUpdate(); err == nil {
		t.Fatal("restarted without update")
	}
}

func TestUpdateProxy(t *testing.T) {
	b := new(Board)
	u := &b.updater
	u.init()
	// Refuse the HTTPS tunnel locally. The request must reach the selected
	// proxy without any connection to GitHub or fallback to a direct request.
	proxy := func() (string, *atomic.Int32) {
		hits := new(atomic.Int32)
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodConnect || r.Host != "github.com:443" {
				t.Errorf("unexpected target %s %s", r.Method, r.Host)
			}
			hits.Add(1)
			w.WriteHeader(http.StatusBadGateway)
		}))
		t.Cleanup(s.Close)
		return s.URL, hits
	}
	first, checks := proxy()
	second, downloads := proxy()
	if _, err := b.CheckUpdate(t.Context(), "manual", first); err == nil || checks.Load() != 1 {
		t.Fatal("check missed proxy", err, checks.Load())
	}
	u.available = &releaseManifest{Version: "65535.0.0"}
	var err error
	u.original, err = os.Stat(t.TempDir())
	mustOK(t, err)
	if err := b.InstallUpdate(t.Context(), u.available.Version, "manual", second); err == nil || downloads.Load() != 1 || checks.Load() != 1 {
		t.Fatal("download missed changed proxy", err, downloads.Load())
	}
	if _, err := b.CheckUpdate(t.Context(), "manual", "http://invalid/path"); err == nil || downloads.Load() != 1 {
		t.Fatal("invalid proxy accepted")
	}
	req, _ := http.NewRequest(http.MethodGet, "https://release-assets.githubusercontent.com/file", nil)
	target, err := u.client.Transport.(*http.Transport).Proxy(req)
	if err != nil || target == nil || target.String() != second || u.client.CheckRedirect(req, nil) != nil {
		t.Fatal("asset redirect must keep proxy and redirect policy", target, err)
	}
	mustOK(t, u.useProxy("direct", ""))
	if u.client.Transport.(*http.Transport).Proxy != nil {
		t.Fatal("direct update still has proxy")
	}
	mustOK(t, u.useProxy("auto", ""))
	if u.client.Transport.(*http.Transport).Proxy == nil || b.proxy != (networkProxy{}) {
		t.Fatal("automatic mode not restored or Codex changed")
	}
}

func TestUpdateRestartConfirmation(t *testing.T) {
	b := new(Board)
	b.updater.installed = "65535.0.0"
	b.tray.unfinished.Store(1)
	b.terminals.tabs = map[string]*localTerminal{"one": {}, "two": {}}
	requests := 0
	relaunch := func(...string) { requests++ }
	mustOK(t, b.updater.restart(relaunch))
	mustOK(t, b.updater.restart(relaunch))
	if requests != 1 {
		t.Fatal("restart should be scheduled exactly once")
	}
	if b.confirmClose(func(opts mygo.MessageOptions) bool {
		if opts.Buttons[0] != "稍后重启" || opts.Buttons[1] != "立即重启" || opts.CancelButton != 0 ||
			!strings.Contains(opts.Detail, "2 个内置终端") || !strings.Contains(opts.Detail, "任务") {
			t.Fatalf("wrong confirmation: %+v", opts)
		}
		return false
	}) || b.terminals.count() != 2 || b.updater.installed == "" {
		t.Fatal("cancel did not preserve the running app and update")
	}
	b.updater.restarting.Store(false) // OnQuitCanceled
	if b.confirmClose(func(opts mygo.MessageOptions) bool { return opts.Buttons[1] != "退出应用" }) {
		t.Fatal("ordinary exit still prompts for restart")
	}
	b.tray.unfinished.Store(0)
	mustOK(t, b.updater.restart(relaunch))
	if requests != 2 || !b.confirmClose(func(opts mygo.MessageOptions) bool {
		return opts.Buttons[1] == "立即重启" && !strings.Contains(opts.Detail, "任务")
	}) {
		t.Fatal("restart with open terminals was blocked")
	}
	b.terminals.tabs = nil
	if !b.confirmClose(func(mygo.MessageOptions) bool { t.Fatal("asked despite idle app"); return false }) {
		t.Fatal("idle restart was blocked")
	}
}

func TestUpdateCorruption(t *testing.T) {
	data := []byte("not an executable")
	m := releaseManifest{Size: int64(len(data)), SHA256: fmt.Sprintf("%x", sha256.Sum256(data))}
	for _, payload := range [][]byte{data, data[:5], append(data, byte(1)), bytes.Repeat([]byte{'X'}, len(data))} {
		f, err := os.CreateTemp(t.TempDir(), "download")
		if err != nil {
			t.Fatal(err)
		}
		if err := verifyDownload(f, bytes.NewReader(payload), &m); err == nil {
			t.Fatal("accepted invalid executable")
		}
	}
}

// Exercise Windows' running-file rename rules in an isolated copy of the test binary.
func TestUpdateRunningExecutable(t *testing.T) {
	if runtime.GOOS != "windows" || runtime.GOARCH != "amd64" {
		t.Skip("Windows x64")
	}
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(exe)
	if err != nil {
		t.Fatal(err)
	}
	if os.Getenv("CODEPAW_UPDATE_FIXTURE") != exe || filepath.Base(exe) != "CodePaw 更新测试.exe" {
		target := filepath.Join(t.TempDir(), "CodePaw 更新测试.exe")
		if err := os.WriteFile(target, data, 0700); err != nil {
			t.Fatal(err)
		}
		cmd := exec.CommandContext(t.Context(), target, "-test.run=^TestUpdateRunningExecutable$")
		cmd.Env = append(os.Environ(), "CODEPAW_UPDATE_FIXTURE="+target)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		return
	}
	b := &Board{}
	next := append(data, byte(0))
	m := &releaseManifest{Version: "65535.0.0", Size: int64(len(next)), SHA256: strings.Repeat("0", 64)}
	mockUpdates(t, b, m, next)
	check := func() {
		if got, err := b.CheckUpdate(t.Context(), "auto", ""); err != nil || got != m.Version {
			t.Fatal(got, err)
		}
	}
	check()
	if err := b.InstallUpdate(t.Context(), m.Version, "auto", ""); err == nil {
		t.Fatal("corruption accepted")
	}
	if current, err := os.ReadFile(exe); err != nil || !bytes.Equal(data, current) {
		t.Fatal("original changed on failure")
	}
	m.SHA256 = fmt.Sprintf("%x", sha256.Sum256(next))
	check()
	if err := b.InstallUpdate(t.Context(), "0.0.1", "auto", ""); err == nil {
		t.Fatal("accepted wrong version")
	}
	if err := b.InstallUpdate(t.Context(), m.Version, "auto", ""); err != nil {
		t.Fatal(err)
	}
	if current, err := os.ReadFile(exe); err != nil || !bytes.Equal(next, current) {
		t.Fatal("wrong installed executable")
	}
	if backup, err := os.ReadFile(exe + ".codepaw.bak"); err != nil || !bytes.Equal(data, backup) {
		t.Fatal("backup missing")
	}
}
