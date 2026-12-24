package main

import (
	"encoding/json"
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
	var calls atomic.Int32
	var last atomic.Value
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
		last.Store(string(body))
		calls.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		for _, event := range []string{
			`{"type":"response.created","response":{"id":"r1"}}`,
			`{"type":"response.output_item.added","output_index":0,"item":{"type":"message","role":"assistant","id":"m1","content":[],"phase":"final_answer"}}`,
			`{"type":"response.output_text.delta","item_id":"m1","output_index":0,"content_index":0,"delta":"添加变更测试"}`,
			`{"type":"response.output_item.done","output_index":0,"item":{"type":"message","role":"assistant","id":"m1","content":[{"type":"output_text","text":"添加变更测试"}],"phase":"final_answer"}}`,
			`{"type":"response.completed","response":{"id":"r1","status":"completed","output":[]}}`,
		} {
			if strings.Contains(string(body), "Predict the 3 most likely next messages") {
				event = strings.ReplaceAll(event, "添加变更测试", `{\"suggestions\":[\"继续\",\"写测试\",\"更新文档\"]}`)
			} else if strings.Contains(string(body), "Rewrite the user's draft") {
				event = strings.ReplaceAll(event, "添加变更测试", `{\"prompt\":\"请补充测试。\"}`)
			}
			fmt.Fprintf(w, "data: %s\n\n", event)
			w.(http.Flusher).Flush()
		}
	}))
	defer mock.Close()
	t.Setenv("CODEX_HOME", home)
	t.Setenv("CODEX_API_KEY", "")
	t.Setenv("OPENAI_API_KEY", "")
	// A fresh Codex home can start a background Git fetch that keeps the CLI
	// pipes open. This fixture needs only local Git and the mock Responses API.
	t.Setenv("GIT_ALLOW_PROTOCOL", "file")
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

	start := func() *client {
		cmd, err := newCommand()
		mustOK(t, err)
		cmd.Dir = home
		c, err := launchServer(cmd, nil, func(string) {}, true)
		mustOK(t, err)
		b.rpc = c
		return c
	}
	c := start()
	defer func() { b.rpc.stop() }()
	draft, err = b.GitSampleMessage(t.Context(), root, s.Version, "gpt-5.4", "low")
	mustOK(t, err)
	source := c.toolSource
	if !source.valid() || draft.Message != "添加变更测试" || calls.Load() != 2 ||
		!strings.Contains(last.Load().(string), "board_message_fixture") {
		t.Fatalf("sample=%+v source=%v calls=%d", draft, source, calls.Load())
	}
	for i := range 2 {
		if i == 1 {
			c.stop()
			c = start()
		}
		_, err = c.sampleGitMessage(t.Context(), "second_fixture", "gpt-5.4", "low")
		mustOK(t, err)
		body := last.Load().(string)
		if c.toolSource != source || calls.Load() != int32(i+3) || strings.Contains(body, "board_message_fixture") ||
			strings.Contains(body, "添加变更测试") || !strings.Contains(body, "second_fixture") {
			t.Fatalf("sample did not reuse a clean source: %v %v calls=%d", source, c.toolSource, calls.Load())
		}
		list := request[struct{ Data []struct{ ID string } }](t, c, "thread/list", object{
			"useStateDbOnly": true, "modelProviders": []string{}, "sourceKinds": []string{"cli", "vscode", "appServer"},
		})
		for _, item := range list.Data {
			if item.ID == source.ThreadID {
				t.Fatal("Git prediction thread appeared in normal history")
			}
		}
	}
	// A stale turn must yield a new clean source, without sending the diff twice.
	c.toolSource.TurnID = c.toolSource.ThreadID
	_, err = c.sampleGitMessage(t.Context(), "third_fixture", "gpt-5.4", "low")
	mustOK(t, err)
	if c.toolSource.ThreadID == source.ThreadID || calls.Load() != 5 {
		t.Fatalf("stale source recovery failed: %+v calls=%d", c.toolSource, calls.Load())
	}
	// Exercise manual prediction against a loaded source and the installed CLI.
	choices, err := b.PredictMessages(t.Context(), c.toolSource.ThreadID, c.toolSource.TurnID, "gpt-5.4", "low", 3)
	mustOK(t, err)
	if strings.Join(choices, "/") != "继续/写测试/更新文档" || calls.Load() != 6 {
		t.Fatalf("expected three choices from one sample, got %v, calls=%d", choices, calls.Load())
	}
	shared := c.toolSource
	optimized, err := b.OptimizePrompt(t.Context(), "", "", "optimize_fixture", "gpt-5.4", "low")
	mustOK(t, err)
	body := last.Load().(string)
	if optimized != "请补充测试。" || calls.Load() != 7 || c.toolSource != shared ||
		!strings.Contains(body, "optimize_fixture") || strings.Contains(body, "third_fixture") ||
		strings.Contains(body, "Write concise Git") || strings.Contains(body, "Predict the 3") {
		t.Fatal("optimization did not use a clean, shared source")
	}
	_, err = c.sampleGitMessage(t.Context(), "last_git_fixture", "gpt-5.4", "low")
	mustOK(t, err)
	if calls.Load() != 8 || c.toolSource != shared || strings.Contains(last.Load().(string), "optimize_fixture") {
		t.Fatal("optimization leaked into a later Git request")
	}
	// An installation upgraded from the Git-only build should keep its cached
	// ID and resume with neutral instructions, even on the first optimization.
	dir := filepath.Join(home, "codepaw", "git-sample")
	legacy := request[struct{ Thread struct{ ID string } }](t, c, "thread/start", object{
		"cwd": dir, "sandbox": "read-only", "approvalPolicy": "never", "threadSource": predictionSource,
		"baseInstructions":      "Write concise Git commit messages. Do not use tools.",
		"developerInstructions": "Use only the file list and changes in the current request.",
	})
	turn, err := c.initToolSample(t.Context(), legacy.Thread.ID)
	mustOK(t, err)
	saved := sampleSource{legacy.Thread.ID, turn}
	data, err := json.Marshal(saved)
	mustOK(t, err)
	mustOK(t, os.WriteFile(filepath.Join(dir, "source.json"), data, 0600))
	c.stop()
	c = start()
	_, err = b.OptimizePrompt(t.Context(), "", "", "upgrade_fixture", "gpt-5.4", "low")
	mustOK(t, err)
	body = last.Load().(string)
	if c.toolSource != saved || calls.Load() != 9 || strings.Contains(body, "Write concise Git") ||
		strings.Contains(body, "Use only the file list") || !strings.Contains(body, "upgrade_fixture") {
		t.Fatalf("legacy tool thread migration failed: reused=%v, stale base=%v, stale developer=%v",
			c.toolSource == saved, strings.Contains(body, "Write concise Git"), strings.Contains(body, "Use only the file list"))
	}
}
