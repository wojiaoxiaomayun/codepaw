package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestLocalReferenceTool(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_STREAM") != "1" {
		t.Skip("requires local Codex CLI")
	}
	cli, err := findCodex()
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	var source atomic.Value
	var count, reads, roleReads atomic.Int32
	keyPattern := regexp.MustCompile(`[A-Z2-7]+-R1`)
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/responses") {
			w.WriteHeader(404)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		payload := string(raw)
		n := count.Add(1)
		item := object{"type": "message", "role": "assistant", "id": fmt.Sprintf("msg_%d", n), "content": []object{{"type": "output_text", "text": "done"}}, "phase": "final_answer"}
		if strings.Contains(payload, "find-role-document") {
			if strings.Contains(payload, "function_call_output") {
				if !strings.Contains(payload, "ROLE_ON_DEMAND") {
					output := payload[strings.Index(payload, "function_call_output"):]
					t.Errorf("role tool did not return document: %s", output[:min(len(output), 500)])
				} else {
					roleReads.Add(1)
				}
			} else if key := keyPattern.FindString(payload); key == "" || !strings.Contains(payload, "ROLE_DIRECT") || strings.Contains(payload, "ROLE_ON_DEMAND") || !strings.Contains(payload, "read_role_resource") {
				t.Error("missing role index or direct content, or sent demand body early")
			} else {
				args, _ := json.Marshal(object{"key": key})
				item = object{"type": "function_call", "id": "fc_role", "call_id": fmt.Sprintf("call_%d", n), "name": "read_role_resource", "namespace": "mcp__codepaw_refs", "arguments": string(args)}
			}
		} else if strings.Contains(payload, "find-context") {
			if strings.Contains(payload, "function_call_output") {
				if !strings.Contains(payload, "SOURCE_PRIVATE_TEXT") {
					output := payload[strings.Index(payload, "function_call_output"):]
					t.Errorf("tool response missing: %s", output[:min(len(output), 500)])
				} else {
					reads.Add(1)
				}
			} else {
				if strings.Contains(payload, "SOURCE_PRIVATE_TEXT") {
					t.Error("eagerly sent title-external history")
				}
				if !strings.Contains(payload, "mcp__codepaw_refs") || !strings.Contains(payload, "read_referenced_thread") {
					t.Error("reference tool not available")
				}
				args, _ := json.Marshal(object{"threadId": source.Load(), "query": "source_private"})
				item = object{"type": "function_call", "id": "fc_board", "call_id": fmt.Sprintf("call_%d", n), "name": "read_referenced_thread", "namespace": "mcp__codepaw_refs", "arguments": string(args)}
			}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		emit := func(kind string, params object) {
			params["type"] = kind
			body, _ := json.Marshal(params)
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", kind, body)
		}
		emit("response.created", object{"response": object{"id": fmt.Sprintf("resp_%d", n)}})
		emit("response.output_item.added", object{"item": item, "output_index": 0})
		emit("response.output_item.done", object{"item": item, "output_index": 0})
		emit("response.completed", object{"response": object{"id": fmt.Sprintf("resp_%d", n), "status": "completed", "output": []object{item}, "usage": object{"input_tokens": 5, "output_tokens": 3, "total_tokens": 8}}})
	}))
	defer mock.Close()
	t.Setenv("CODEX_HOME", root)
	t.Setenv("CODEX_THREAD_ID", "")
	t.Setenv("CODEX_INTERNAL_ORIGINATOR_OVERRIDE", "")
	cfg := "model = \"gpt-5.4\"\nmodel_provider = \"localtest\"\n[model_providers.localtest]\nname = \"Local Test\"\nbase_url = \"" + mock.URL + "/v1\"\nwire_api = \"responses\"\n"
	if err := os.WriteFile(filepath.Join(root, "config.toml"), []byte(cfg), 0600); err != nil {
		t.Fatal(err)
	}
	events := make(chan string, 500)
	start := func() *client {
		cmd := exec.Command(cli, "app-server", "--stdio")
		cmd.Dir = root
		c, err := launch(cmd, func(s string) { events <- s })
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	board := testBoard(t, t.TempDir())
	board.rpc = start()
	defer func() { board.rpc.stop() }()
	access := "full"
	call := func(method string, p object) string {
		t.Helper()
		p["access"] = access
		body, _ := json.Marshal(p)
		reply, err := board.Request(context.Background(), method, string(body))
		if err != nil {
			t.Fatalf("%s: %v", method, err)
		}
		return reply
	}
	create := func() string {
		var v struct{ Thread struct{ ID string } }
		if json.Unmarshal([]byte(call("thread/start", object{"cwd": root})), &v) != nil || v.Thread.ID == "" {
			t.Fatal("no thread ID")
		}
		return v.Thread.ID
	}
	run := func(id, text string, refs ...string) {
		t.Helper()
		p := object{"threadId": id, "input": []object{{"type": "text", "text": text}}}
		if text == "find-role-document" {
			mustOK(t, board.SaveResource(resource{ID: "doc", Name: "Example", Text: "ROLE_ON_DEMAND"}))
			rev, err := board.SaveRole(role{ID: "reviewer", Name: "Reviewer", Description: []rolePart{{Text: "ROLE_DIRECT"}}, Groups: []roleGroup{{ID: "docs", Name: "Docs", Mode: "demand", Members: []string{"doc"}}}})
			mustOK(t, err)
			req := roleTurnRequest{ID: "reviewer", Revision: rev}
			plan, err := board.PreviewRoleTurn(req)
			mustOK(t, err)
			req.Stamp = plan.Stamp
			p["codePawRole"] = req
		}
		if len(refs) > 0 {
			p["codePawReferenceIds"] = refs
		}
		call("turn/start", p)
		timer := time.After(30 * time.Second)
		for {
			select {
			case raw := <-events:
				var ev struct {
					Method string
					Params struct {
						ThreadID string
						Turn     struct{ Status string }
					}
				}
				_ = json.Unmarshal([]byte(raw), &ev)
				if ev.Method == "error" || strings.Contains(raw, "requestApproval") {
					t.Log(raw[:min(len(raw), 650)])
				}
				if ev.Method == "turn/completed" && ev.Params.ThreadID == id {
					if ev.Params.Turn.Status != "completed" {
						t.Fatalf("turn failed %s", raw[:min(len(raw), 600)])
					}
					board.rpc.mu.Lock()
					active := board.rpc.refs.grants[board.rpc.refs.tokens[id]] != nil
					board.rpc.mu.Unlock()
					if active {
						t.Fatal("reference grant outlived turn")
					}
					return
				}
			case <-timer:
				t.Fatal("turn timeout")
			}
		}
	}
	run(create(), "find-role-document")
	if roleReads.Load() != 1 {
		t.Fatal("role document was not read")
	}
	src := create()
	run(src, "SOURCE_PRIVATE_TEXT")
	for i := 0; i < 9; i++ {
		run(src, fmt.Sprintf("More recent question %d", i))
	}
	source.Store(src)
	legacy := request[struct{ Thread struct{ ID string } }](t, board.rpc, "thread/start", object{"cwd": root, "sandbox": "danger-full-access", "approvalPolicy": "never"}).Thread.ID
	run(legacy, "before MCP")
	access = "read-only"
	prompt := "find-context\n\n[引用会话 \"Earlier discussion\"]\n会话 ID：" + src + "\n[/引用会话]"
	run(create(), prompt, src)
	if reads.Load() != 1 {
		t.Fatal("new thread did not read reference")
	}
	board.rpc.stop()
	board.rpc = start()
	access = "workspace"
	call("thread/resume", object{"threadId": legacy, "cwd": root, "excludeTurns": true})
	run(legacy, prompt, src)
	if reads.Load() != 2 {
		t.Fatal("resumed thread did not read reference")
	}
}
