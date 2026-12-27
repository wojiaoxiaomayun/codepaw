package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func request[T any](t *testing.T, c *client, m string, p object) T {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	result, err := c.call(ctx, m, p)
	if err != nil {
		t.Fatalf("%s: %s", m, err)
	}
	var r T
	if err = json.Unmarshal(result, &r); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestReadOnly(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_LOCAL") != "1" {
		t.Skip("opt in to local history check")
	}
	cmd, err := newCommand()
	if err != nil {
		t.Fatal(err)
	}
	c, e := launch(cmd, func(string) {})
	if e != nil {
		t.Fatal(e)
	}
	defer c.stop()
	cwd, _ := os.Getwd()
	history := request[struct{ Data []struct{ ID string } }](t, c, "thread/list", object{"cwd": cwd, "modelProviders": []string{}, "sourceKinds": []string{"cli", "vscode", "appServer"}, "useStateDbOnly": true, "sortKey": "updated_at", "limit": 5})
	if len(history.Data) == 0 {
		t.Skip("no local threads for this folder")
	}
	grouped := request[struct{ Data []struct{ ID, Cwd string } }](t, c, "thread/list", object{
		"cwd": []string{cwd, filepath.Join(cwd, "tools", "icon")}, "modelProviders": []string{},
		"sourceKinds": []string{"cli", "vscode", "appServer"}, "useStateDbOnly": true, "sortKey": "updated_at", "limit": 10,
	})
	found := false
	for _, thread := range grouped.Data {
		if !strings.EqualFold(thread.Cwd, cwd) && !strings.EqualFold(thread.Cwd, filepath.Join(cwd, "tools", "icon")) {
			t.Fatal("group filter returned unrelated directory")
		}
		if thread.ID == history.Data[0].ID {
			found = true
		}
	}
	if !found {
		t.Fatal("group history missing the current project")
	}
	turns := request[struct {
		Data []struct{ Items []struct{ Type string } }
	}](t, c, "thread/turns/list", object{"threadId": history.Data[0].ID, "itemsView": "full", "limit": 3, "sortDirection": "desc"})
	counts := map[string]int{}
	for _, turn := range turns.Data {
		for _, item := range turn.Items {
			counts[item.Type]++
		}
	}
	t.Log("History item counts:", counts)
	models := request[struct{ Data []json.RawMessage }](t, c, "model/list", object{"limit": 100})
	t.Log("Models:", len(models.Data))
}

func TestAccess(t *testing.T) {
	for _, method := range []string{"thread/start", "thread/resume", "turn/start"} {
		for _, tt := range []struct{ access, mode, policy, approval string }{
			{"read-only", "read-only", "readOnly", "on-request"},
			{"workspace", "workspace-write", "workspaceWrite", "on-request"},
			{"full", "danger-full-access", "dangerFullAccess", "never"},
		} {
			p := object{"access": tt.access, "sandbox": "unexpected", "approvalPolicy": "unexpected", "sandboxPolicy": object{"type": "unexpected"}}
			if err := applyAccess(method, p); err != nil {
				t.Fatal(err)
			}
			if p["access"] != nil || p["approvalPolicy"] != tt.approval {
				t.Fatal(p)
			}
			if method == "turn/start" {
				if p["sandbox"] != nil || p["sandboxPolicy"].(object)["type"] != tt.policy {
					t.Fatal(p)
				}
			} else if p["sandbox"] != tt.mode || p["sandboxPolicy"] != nil {
				t.Fatal(p)
			}
		}
		for _, v := range []any{"bad", "", nil, true} {
			if applyAccess(method, object{"access": v}) == nil {
				t.Fatal("invalid access accepted")
			}
		}
	}
}

func checkLocalHistoryActions(t *testing.T, b *Board, thread, cwd string) {
	t.Helper()
	call := func(method string, params object) string {
		body, _ := json.Marshal(params)
		result, err := b.Request(context.Background(), method, string(body))
		if err != nil {
			t.Fatalf("%s: %v", method, err)
		}
		return result
	}
	list := func(id string) []struct{ ID string } {
		var turns struct{ Data []struct{ ID string } }
		if err := json.Unmarshal([]byte(call("thread/turns/list", object{"threadId": id, "sortDirection": "desc", "itemsView": "full", "limit": 20})), &turns); err != nil {
			t.Fatal(err)
		}
		return turns.Data
	}
	before := list(thread)
	if len(before) < 2 {
		t.Fatal("missing fork source")
	}
	var fork struct{ Thread struct{ ID, Cwd string } }
	result := call("thread/fork", object{"threadId": thread, "lastTurnId": before[1].ID, "cwd": cwd, "access": "workspace"})
	if json.Unmarshal([]byte(result), &fork) != nil || fork.Thread.ID == thread || fork.Thread.ID == "" || !strings.EqualFold(fork.Thread.Cwd, cwd) {
		t.Fatal("invalid fork destination")
	}
	if len(list(fork.Thread.ID)) != len(before)-1 || len(list(thread)) != len(before) {
		t.Fatal("fork did not preserve the original or respect the selected turn")
	}
	call("thread/name/set", object{"threadId": thread, "name": "board-history-check"})
	for _, archived := range []bool{false, true, false} {
		if archived {
			call("thread/archive", object{"threadId": thread})
		}
		result := call("thread/list", object{"includedThreadIds": []string{thread}, "useStateDbOnly": true, "modelProviders": []string{}, "archived": archived})
		if !strings.Contains(result, thread) || !strings.Contains(result, "board-history-check") {
			t.Fatalf("archived=%v missing thread or name %.200s", archived, result)
		}
		if archived {
			call("thread/unarchive", object{"threadId": thread})
		}
	}
}

func TestSteerParams(t *testing.T) {
	text := object{"type": "text", "text": "追加", "extra": true}
	params := object{"threadId": "one", "expectedTurnId": "turn", "access": "full", "input": []any{
		text, object{"type": "image", "url": "data:image/png;base64,YQ=="},
		object{"type": "skill", "name": "cb-test", "path": filepath.Join(t.TempDir(), "SKILL.md")},
	}}
	got, err := steerParams(params)
	if err != nil || len(got) != 3 || len(got["input"].([]object)) != 3 || got["input"].([]object)[0]["extra"] != nil {
		t.Fatalf("unexpected steer fields: %v %v", got, err)
	}
	for _, bad := range []object{
		{"threadId": "one", "input": []any{text}},
		{"threadId": "one", "expectedTurnId": "turn", "input": []any{text}, "codePawReferenceIds": []any{"two"}},
		{"threadId": "one", "expectedTurnId": "turn", "input": []any{text, object{"type": "localImage", "path": "private.png"}}},
		{"threadId": "one", "expectedTurnId": "turn", "input": []any{object{"type": "image", "url": "https://example.test/test.png"}}},
	} {
		if _, err := steerParams(bad); err == nil {
			t.Fatal("accepted invalid steer")
		}
	}
}

func TestSteerPastes(t *testing.T) {
	span := func(start, end float64) object {
		return object{"placeholder": "[已粘贴文本 · 1 字符]", "extra": true,
			"byteRange": object{"start": start, "end": end, "extra": true}}
	}
	input := object{"type": "text", "text": "看🚀字", "text_elements": []any{
		span(-1, 3), span(2, 7), span(3, 4), span(3, 7.5), span(3, 7), span(3, 10), span(7, 11), span(7, 10),
	}}
	got, err := steerParams(object{"threadId": "one", "expectedTurnId": "turn", "input": []any{input}})
	if err != nil {
		t.Fatal(err)
	}
	part := got["input"].([]object)[0]
	elements, _ := part["text_elements"].([]object)
	if part["text"] != input["text"] || len(elements) != 2 || len(elements[0]) != 2 ||
		len(elements[0]["byteRange"].(object)) != 2 || elements[0]["byteRange"].(object)["start"] != 3 ||
		elements[1]["byteRange"].(object)["end"] != 10 {
		t.Fatalf("unexpected paste metadata: %v", part)
	}
}

func TestLocalStream(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_STREAM") != "1" {
		t.Skip("requires local Codex CLI")
	}
	cli, e := findCodex()
	if e != nil {
		t.Fatal(e)
	}
	root := t.TempDir()
	icon, err := os.ReadFile("public/codepaw.png")
	if err != nil {
		t.Fatal(err)
	}
	imageURL := "data:image/png;base64," + base64.StdEncoding.EncodeToString(icon)
	var gotImage, gotSkill atomic.Bool
	var gotSteer atomic.Bool
	paste := strings.Repeat("中文🚀", 400)
	var patched atomic.Bool
	steerReady, release := make(chan struct{}, 1), make(chan struct{})
	var n atomic.Int32
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/responses") {
			w.WriteHeader(404)
			return
		}
		payload, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		if strings.Contains(string(payload), "input_image") && strings.Contains(string(payload), imageURL) {
			gotImage.Store(true)
		}
		if strings.Contains(string(payload), "cb-test-skill-instruction") {
			gotSkill.Store(true)
		}
		id := n.Add(1)
		w.Header().Set("Content-Type", "text/event-stream")
		event := func(kind string, params object) {
			params["type"] = kind
			body, _ := json.Marshal(params)
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", kind, body)
			w.(http.Flusher).Flush()
		}
		msg := object{"type": "message", "role": "assistant", "id": fmt.Sprintf("msg_%d", id), "content": []any{}, "phase": "final_answer"}
		event("response.created", object{"response": object{"id": fmt.Sprintf("resp_%d", id)}})
		if strings.Contains(string(payload), "board-undo-fixture") && !patched.Swap(true) {
			patchText := "*** Begin Patch\n*** Update File: restore.txt\n@@\n-before\n+after\n*** End Patch\n"
			patch := object{"id": "patch_1", "call_id": "patch_call", "type": "custom_tool_call", "name": "apply_patch", "input": patchText}
			event("response.output_item.added", object{"item": patch, "output_index": 0})
			event("response.output_item.done", object{"item": patch, "output_index": 0})
			event("response.completed", object{"response": object{"id": fmt.Sprintf("resp_%d", id), "status": "completed", "output": []any{patch}}})
			return
		}
		if strings.Contains(string(payload), "board-follow-up "+paste+" done") {
			gotSteer.Store(true)
		} else if strings.Contains(string(payload), "board-steer-fixture") {
			select {
			case steerReady <- struct{}{}:
			default:
			}
			select {
			case <-release:
			case <-r.Context().Done():
			case <-time.After(15 * time.Second):
			}
		}
		event("response.output_item.added", object{"item": msg, "output_index": 0})
		event("response.output_text.delta", object{"item_id": msg["id"], "output_index": 0, "content_index": 0, "delta": "本地"})
		time.Sleep(100 * time.Millisecond)
		event("response.output_text.delta", object{"item_id": msg["id"], "output_index": 0, "content_index": 0, "delta": "测试"})
		msg["content"] = []object{{"type": "output_text", "text": "本地测试"}}
		event("response.output_item.done", object{"item": msg, "output_index": 0})
		event("response.completed", object{"response": object{"id": fmt.Sprintf("resp_%d", id), "status": "completed", "output": []any{msg}, "usage": object{"input_tokens": 6, "output_tokens": 4, "total_tokens": 10}}})
	}))
	defer mock.Close()
	t.Setenv("CODEX_HOME", root)
	t.Setenv("CODEX_THREAD_ID", "")
	t.Setenv("CODEX_INTERNAL_ORIGINATOR_OVERRIDE", "")
	cfg := "model = \"gpt-5.5\"\nmodel_provider = \"localtest\"\n[model_providers.localtest]\nname = \"Local Test\"\nbase_url = \"" + mock.URL + "/v1\"\nwire_api = \"responses\"\n"
	if e := os.WriteFile(filepath.Join(root, "config.toml"), []byte(cfg), 0600); e != nil {
		t.Fatal(e)
	}
	skillDir := filepath.Join(root, "skills", "cb-test")
	if err := os.MkdirAll(skillDir, 0700); err != nil {
		t.Fatal(err)
	}
	skillPath := filepath.Join(skillDir, "SKILL.md")
	if err := os.WriteFile(skillPath, []byte("---\nname: cb-test\ndescription: UI test fixture\n---\ncb-test-skill-instruction\n"), 0600); err != nil {
		t.Fatal(err)
	}
	events := make(chan string, 500)
	board := &Board{}
	start := func() *client {
		cmd := exec.Command(cli, "app-server", "--stdio")
		cmd.Dir = os.TempDir()
		c, e := launch(cmd, func(s string) { events <- board.undo.observe(s) })
		if e != nil {
			t.Fatal(e)
		}
		return c
	}
	c := start()
	defer func() { c.stop() }()
	board.rpc = c
	for q, want := range map[string]string{"": "skills", "SKILL.md": "skills/cb-test/SKILL.md", "cb-test/SKILL": "skills/cb-test/SKILL.md"} {
		params, _ := json.Marshal(object{"query": q, "roots": []string{root}, "cancellationToken": "v-1"})
		result, err := board.Request(context.Background(), "fuzzyFileSearch", string(params))
		if err != nil {
			t.Fatal(err)
		}
		var files struct{ Files []struct{ Path string } }
		if err := json.Unmarshal([]byte(result), &files); err != nil {
			t.Fatal(err)
		}
		found := false
		for _, f := range files.Files {
			if strings.EqualFold(filepath.ToSlash(f.Path), want) {
				found = true
			}
		}
		t.Logf("query=%q files=%d, includes fixture: %t", q, len(files.Files), found)
		if !found {
			t.Fatalf("fixture missing for %q", q)
		}
	}
	// The initial composer has no project, but must still see CODEX_HOME/skills.
	list, err := board.Request(context.Background(), "skills/list", `{"cwds":[],"forceReload":true}`)
	if err != nil {
		t.Fatal(err)
	}
	var skills struct {
		Data []struct {
			Skills []struct {
				Name, Path, Scope string
				Enabled           bool
			}
		}
	}
	if err := json.Unmarshal([]byte(list), &skills); err != nil {
		t.Fatal(err)
	}
	foundSkill := false
	for _, row := range skills.Data {
		for _, sk := range row.Skills {
			if sk.Name == "cb-test" && sk.Enabled && sk.Scope != "repo" {
				foundSkill = true
				skillPath = sk.Path
			}
		}
	}
	if !foundSkill {
		t.Fatal("missing skill")
	}
	ids := []string{}
	for i := 0; i < 2; i++ {
		params := object{"cwd": root, "access": []string{"full", "workspace"}[i]}
		if err := applyAccess("thread/start", params); err != nil {
			t.Fatal(err)
		}
		res := request[struct {
			Thread         struct{ ID string }
			ModelProvider  string
			Sandbox        struct{ Type string }
			ApprovalPolicy string
		}](t, c, "thread/start", params)
		t.Logf("requested %s, received %s %s", params["sandbox"], res.Sandbox.Type, res.ApprovalPolicy)
		// A clean Windows profile may not have a workspace sandbox provisioned yet.
		restricted := i == 1 && res.Sandbox.Type == "readOnly"
		if (!restricted && res.Sandbox.Type != []string{"dangerFullAccess", "workspaceWrite"}[i]) || res.ApprovalPolicy != params["approvalPolicy"] {
			t.Fatalf("unexpected policy %s %s", res.Sandbox.Type, res.ApprovalPolicy)
		}
		if res.ModelProvider != "localtest" {
			t.Fatal("unexpected model provider")
		}
		ids = append(ids, res.Thread.ID)
	}
	pastedInput := func(prefix string) object {
		return object{"type": "text", "text": prefix + paste + " done", "text_elements": []object{{
			"placeholder": "[已粘贴文本 · 1,200 字符]", "byteRange": object{"start": len(prefix), "end": len(prefix + paste)},
		}}}
	}
	run := func(selected []string, modes ...string) {
		outputs := map[string]string{}
		for i, id := range selected {
			input := []object{pastedInput("local test ")}
			if len(selected) == 2 {
				if i == 0 {
					input = []object{{"type": "image", "url": imageURL}}
				} else {
					input = []object{{"type": "text", "text": "$cb-test local test"}, {"type": "skill", "name": "cb-test", "path": skillPath}}
				}
			}
			params := object{"threadId": id, "input": input, "access": modes[i]}
			if err := applyAccess("turn/start", params); err != nil {
				t.Fatal(err)
			}
			request[object](t, c, "turn/start", params)
		}
		completed := 0
		timeout := time.After(30 * time.Second)
		for completed < len(selected) {
			select {
			case raw := <-events:
				var ev struct {
					Method string
					Params struct {
						ThreadID, Delta string
						Turn            struct{ Status string }
						Error           struct{ Message string }
					}
				}
				_ = json.Unmarshal([]byte(raw), &ev)
				switch ev.Method {
				case "item/agentMessage/delta":
					outputs[ev.Params.ThreadID] += ev.Params.Delta
				case "turn/completed":
					if ev.Params.Turn.Status != "completed" {
						t.Fatalf("unexpected status %s", ev.Params.Turn.Status)
					}
					completed++
				case "error":
					t.Log(ev.Params.Error.Message)
				}
			case <-timeout:
				t.Fatal("stream timeout")
			}
		}
		for _, id := range selected {
			if outputs[id] != "本地测试" {
				t.Fatalf("stream mismatch: %q", outputs[id])
			}
		}
	}
	run(ids, "full", "workspace")
	if !gotImage.Load() || !gotSkill.Load() {
		t.Fatalf("input received by model: image=%t skill=%t", gotImage.Load(), gotSkill.Load())
	}
	run(ids[:1], "read-only")
	c.stop()
	c = start()
	// The todo picker validates the saved thread and loads its latest turns
	// before resuming it in a new Board process.
	previous := request[struct {
		Thread struct {
			ID, Cwd string
			Status  struct{ Type string }
		}
	}](t, c, "thread/read", object{"threadId": ids[0], "includeTurns": false})
	if previous.Thread.ID != ids[0] || !strings.EqualFold(previous.Thread.Cwd, root) || previous.Thread.Status.Type == "active" {
		t.Fatalf("wrong todo destination after restart: %+v", previous.Thread)
	}
	recent := request[struct{ Data []struct{ Status string } }](t, c, "thread/turns/list", object{"threadId": ids[0], "itemsView": "full", "limit": 5, "sortDirection": "desc"})
	if len(recent.Data) != 2 || recent.Data[0].Status != "completed" {
		t.Fatalf("unexpected history before resume: %+v", recent.Data)
	}
	params := object{"threadId": ids[0], "cwd": root, "excludeTurns": true, "access": "full"}
	if err := applyAccess("thread/resume", params); err != nil {
		t.Fatal(err)
	}
	res := request[struct {
		Thread         struct{ ID, Cwd string }
		Sandbox        struct{ Type string }
		ApprovalPolicy string
	}](t, c, "thread/resume", params)
	if res.Thread.ID != ids[0] || !strings.EqualFold(res.Thread.Cwd, root) {
		t.Fatal("resume changed the thread or project")
	}
	if res.Sandbox.Type != "dangerFullAccess" || res.ApprovalPolicy != "never" {
		t.Fatal("resume ignored access mode")
	}
	run(ids[:1], "full")
	turns := request[struct{ Data []json.RawMessage }](t, c, "thread/turns/list", object{"threadId": ids[0], "itemsView": "full", "sortDirection": "desc", "limit": 3})
	if len(turns.Data) == 3 && !strings.Contains(string(turns.Data[2]), imageURL) {
		t.Error("image missing from history")
	}
	if len(turns.Data) != 3 {
		t.Fatalf("expected 3 turns, got %d", len(turns.Data))
	}
	if !strings.Contains(string(turns.Data[1]), "local test "+paste+" done") ||
		!strings.Contains(string(turns.Data[1]), "[已粘贴文本 · 1,200 字符]") {
		t.Errorf("paste text or range missing after restart: %.260s", turns.Data[1])
	}

	// Hold a local model response open so the actual app-server must accept
	// the follow-up on that same turn before the first response completes.
	board.rpc = c
	startTurn := object{"threadId": ids[0], "access": "full", "input": []object{{"type": "text", "text": "board-steer-fixture"}}}
	if err := applyAccess("turn/start", startTurn); err != nil {
		t.Fatal(err)
	}
	running := request[struct{ Turn struct{ ID string } }](t, c, "turn/start", startTurn)
	select {
	case <-steerReady:
	case <-time.After(20 * time.Second):
		t.Fatal("no model request to steer")
	}
	body, _ := json.Marshal(object{"threadId": ids[0], "expectedTurnId": running.Turn.ID, "input": []object{pastedInput("board-follow-up ")}})
	result, err := board.Request(context.Background(), "turn/steer", string(body))
	close(release)
	if err != nil || !strings.Contains(result, running.Turn.ID) {
		t.Fatalf("steer result %s: %v", result, err)
	}
	timeout := time.After(25 * time.Second)
	for {
		select {
		case raw := <-events:
			var ev struct {
				Method string
				Params struct{ Turn struct{ ID, Status string } }
			}
			_ = json.Unmarshal([]byte(raw), &ev)
			if ev.Method == "turn/completed" && ev.Params.Turn.ID == running.Turn.ID {
				if !gotSteer.Load() || ev.Params.Turn.Status != "completed" {
					t.Fatalf("follow-up delivered=%t, status=%s", gotSteer.Load(), ev.Params.Turn.Status)
				}
				checkPatchUndo(t, board, root, ids[0], events)
				// A fork from a temporary chat must be able to use an independent cwd.
				workspace, err := testBoard(t, t.TempDir()).NewTemporaryWorkspace()
				mustOK(t, err)
				checkLocalHistoryActions(t, board, ids[0], workspace)
				return
			}
		case <-timeout:
			t.Fatal("steered turn did not finish")
		}
	}
}
