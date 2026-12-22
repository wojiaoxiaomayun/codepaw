package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

// Run the installed CLI against an isolated local Responses API, without using
// the user's projects, config, credentials or model quota.
func TestGitMessageLocal(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_STREAM") != "1" {
		t.Skip("requires local Codex CLI")
	}
	root := newGitFixture(t)
	home := t.TempDir()
	var received atomic.Bool
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/responses") {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		if strings.Contains(string(body), "board_message_fixture") {
			received.Store(true)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		for _, event := range []string{
			`{"type":"response.created","response":{"id":"r1"}}`,
			`{"type":"response.output_item.added","output_index":0,"item":{"type":"message","role":"assistant","id":"m1","content":[],"phase":"final_answer"}}`,
			`{"type":"response.output_text.delta","item_id":"m1","output_index":0,"content_index":0,"delta":"添加变更测试"}`,
			`{"type":"response.output_item.done","output_index":0,"item":{"type":"message","role":"assistant","id":"m1","content":[{"type":"output_text","text":"添加变更测试"}],"phase":"final_answer"}}`,
			`{"type":"response.completed","response":{"id":"r1","status":"completed","output":[]}}`,
		} {
			fmt.Fprintf(w, "data: %s\n\n", event)
			w.(http.Flusher).Flush()
		}
	}))
	defer mock.Close()
	t.Setenv("CODEX_HOME", home)
	t.Setenv("CODEX_API_KEY", "")
	t.Setenv("OPENAI_API_KEY", "")
	cfg := "model = \"gpt-5.4\"\nmodel_provider = \"localtest\"\n[model_providers.localtest]\nname = \"Local Test\"\nbase_url = \"" + mock.URL + "/v1\"\nwire_api = \"responses\"\n"
	if err := os.WriteFile(filepath.Join(home, "config.toml"), []byte(cfg), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "sample.txt"), []byte("board_message_fixture\n"), 0600); err != nil {
		t.Fatal(err)
	}
	b := new(Board)
	s, err := b.GitStatus(t.Context(), root)
	if err != nil {
		t.Fatal(err)
	}
	draft, err := b.GitMessage(t.Context(), root, s.Version, "gpt-5.4")
	if err != nil || draft.Message != "添加变更测试" || !received.Load() {
		t.Fatalf("draft=%+v sent=%t err=%v", draft, received.Load(), err)
	}
}
