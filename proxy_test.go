package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
)

func TestProxySettings(t *testing.T) {
	base := []string{"SAMPLE=yes", "http_proxy=old", "HTTPS_PROXY=old", "ALL_PROXY=old", "no_proxy=old"}
	for _, input := range []string{"", "127.0.0.1:7890", "ftp://proxy", "http://host:", "http://host:0", "https://host:99999", "http://user:pw@host", "http://host/path", "http://a?q=secret", "http://host#xx", "http://a\nx=y"} {
		if _, err := parseProxy("manual", input); err == nil {
			t.Errorf("accepted %q", input)
		}
	}
	if _, err := parseProxy("unexpected", ""); err == nil {
		t.Fatal("invalid mode")
	}
	for mode, want := range map[string][]string{
		"auto":   base,
		"direct": {"SAMPLE=yes", "NO_PROXY=*"},
		"manual": {"SAMPLE=yes", "HTTP_PROXY=http://127.0.0.1:7890", "HTTPS_PROXY=http://127.0.0.1:7890", "ALL_PROXY=http://127.0.0.1:7890", "NO_PROXY=localhost,127.0.0.1,::1"},
	} {
		p, err := parseProxy(mode, " http://127.0.0.1:7890/ ")
		if err != nil {
			t.Fatal(err)
		}
		got := p.environment(base)
		if !slices.Equal(got, want) {
			t.Errorf("%s: %v", mode, got)
		}
	}
}

func TestProxyProbe(t *testing.T) {
	var count atomic.Int64
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count.Add(1)
		if r.URL.String() != "http://api.invalid/v1/models" || r.Header.Get("Authorization") != "" {
			t.Errorf("unexpected request %v", r.URL)
		}
		w.WriteHeader(401)
	}))
	defer server.Close()
	p, err := parseProxy("manual", server.URL)
	if err != nil {
		t.Fatal(err)
	}
	result, err := p.probeModels(t.Context(), "http://api.invalid/v1?private=masked")
	if err != nil || !result.Warning || !strings.Contains(result.Message, "401") || count.Load() != 1 {
		t.Fatalf("%+v %v", result, err)
	}
	local := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/models" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		w.WriteHeader(200)
	}))
	defer local.Close()
	for _, proxy := range []networkProxy{p, {direct: true}} {
		result, err = proxy.probeModels(t.Context(), local.URL+"/v1")
		if err != nil || result.Warning || count.Load() != 1 {
			t.Fatalf("loopback %+v %v", result, err)
		}
	}
	server.Close()
	_, err = p.probeModels(t.Context(), "https://api.invalid/v1")
	if err == nil || strings.Contains(err.Error(), "api.invalid") {
		t.Fatal("unreachable proxy or leaked address")
	}
}

func TestProxyLocalCodex(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_STREAM") != "1" {
		t.Skip("requires local Codex CLI")
	}
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	t.Setenv("CODEX_API_KEY", "")
	t.Setenv("OPENAI_API_KEY", "")
	t.Setenv("OPENAI_BASE_URL", "")
	var count atomic.Int64
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Host == "api.invalid" && r.URL.Path == "/v1/models" {
			count.Add(1)
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, "{\"data\":[]}")
			return
		}
		w.WriteHeader(404)
	}))
	defer mock.Close()
	cfg := "model = \"gpt-5.4\"\nmodel_provider = \"localtest\"\n[model_providers.localtest]\nname = \"Local Test\"\nbase_url = \"http://api.invalid/v1\"\nwire_api = \"responses\"\n"
	if err := os.WriteFile(filepath.Join(home, "config.toml"), []byte(cfg), 0600); err != nil {
		t.Fatal(err)
	}
	b := new(Board)
	test, err := b.TestProxy(t.Context(), "manual", mock.URL)
	if err != nil || test.Warning || count.Load() == 0 {
		t.Fatalf("test=%+v err=%v count=%d", test, err, count.Load())
	}
	if b.current() != nil || b.proxy != (networkProxy{}) {
		t.Fatal("test changed live proxy")
	}
	if err := b.Connect("manual", mock.URL); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if c := b.current(); c != nil {
			c.stop()
		}
	}()
	first := b.current()
	if first == nil || !slices.Contains(first.cmd.Env, "HTTPS_PROXY="+mock.URL) {
		t.Fatal("proxy not installed")
	}
	first.mu.Lock()
	first.active["test"] = true
	first.mu.Unlock()
	if b.Connect("direct", "") == nil || b.current() != first {
		t.Fatal("stopped active task")
	}
	first.mu.Lock()
	delete(first.active, "test")
	first.mu.Unlock()
	if err := b.Connect("direct", ""); err != nil {
		t.Fatal(err)
	}
	second := b.current()
	if second == nil || first == second || !slices.Contains(second.cmd.Env, "NO_PROXY=*") {
		t.Fatal("proxy not changed")
	}
}
