package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"codepaw/internal/version"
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
		if got, err := b.CheckUpdate(t.Context()); err != nil || got != "" {
			t.Fatal(got, err)
		}
	}
	m.Version = "65535.0.0"
	m.Size = maxUpdateSize + 1
	if _, err := b.CheckUpdate(t.Context()); err == nil {
		t.Fatal("oversized exe")
	}
	m.Size = 1
	m.SHA256 = "invalid"
	if _, err := b.CheckUpdate(t.Context()); err == nil {
		t.Fatal("invalid SHA-256")
	}
	for _, url := range []string{"http://github.com/bad", "https://github.com.example.org/bad", "https://github.com@localhost/bad"} {
		req, _ := http.NewRequest("GET", url, nil)
		if releaseRedirect(req, nil) == nil {
			t.Fatal("unsafe redirect", url)
		}
	}
	if err := b.InstallUpdate(t.Context(), "65535.0.0"); err == nil {
		t.Fatal("install without verified manifest")
	}
	if err := b.RestartForUpdate(); err == nil {
		t.Fatal("restarted without update")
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
		if got, err := b.CheckUpdate(t.Context()); err != nil || got != m.Version {
			t.Fatal(got, err)
		}
	}
	check()
	if err := b.InstallUpdate(t.Context(), m.Version); err == nil {
		t.Fatal("corruption accepted")
	}
	if current, err := os.ReadFile(exe); err != nil || !bytes.Equal(data, current) {
		t.Fatal("original changed on failure")
	}
	m.SHA256 = fmt.Sprintf("%x", sha256.Sum256(next))
	check()
	if err := b.InstallUpdate(t.Context(), "0.0.1"); err == nil {
		t.Fatal("accepted wrong version")
	}
	if err := b.InstallUpdate(t.Context(), m.Version); err != nil {
		t.Fatal(err)
	}
	if current, err := os.ReadFile(exe); err != nil || !bytes.Equal(next, current) {
		t.Fatal("wrong installed executable")
	}
	if backup, err := os.ReadFile(exe + ".codepaw.bak"); err != nil || !bytes.Equal(data, backup) {
		t.Fatal("backup missing")
	}
	b.tray.unfinished.Store(1)
	if err := b.RestartForUpdate(); err == nil {
		t.Fatal("busy update restart")
	}
}
