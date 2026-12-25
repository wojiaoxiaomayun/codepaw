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
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestAppGrantIsolation(t *testing.T) {
	b := testBoard(t, t.TempDir())
	events := make(chan string, 16)
	c := &client{done: make(chan struct{}), emit: func(line string) { events <- line }}
	b.rpc = c
	p := object{"codePawApp": true}
	token, err := c.openReferenceTool(p)
	mustOK(t, err)
	defer c.refs.server.Close()
	other := object{}
	_, err = c.openReferenceTool(other)
	mustOK(t, err)
	if other["config"].(object)["mcp_servers.codepaw_app"] != nil || p["codePawApp"] != nil {
		t.Fatal("unexpected profile")
	}
	secret := c.refs.appTokens[token]
	if secret == token || secret == "" {
		t.Fatal("shared credential")
	}
	req := func(auth, origin, tool string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://"+c.refs.server.Addr+"/app", strings.NewReader(fmt.Sprintf(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":%q,"arguments":{}}}`, tool)))
		r.Header.Set(appHeader, auth)
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		c.serveReferences(w, r)
		return w
	}
	if req(token, "", "list_modules").Code != 403 || req(secret, "https://example.org", "list_modules").Code != 403 || !strings.Contains(req(secret, "", "list_modules").Body.String(), `"isError":true`) {
		t.Fatal("accepted invalid request")
	}
	c.refs.tokens["a"] = token
	c.refs.grants[token] = &referenceGrant{app: "one", dest: "a", closed: make(chan struct{})}
	if !strings.Contains(req(secret, "", "Board.Request").Body.String(), `"isError":true`) {
		t.Fatal("accepted arbitrary method")
	}
	out := make(chan string, 1)
	go func() { out <- req(secret, "", "list_modules").Body.String() }()
	var ev struct{ Params struct{ ID, Grant string } }
	select {
	case line := <-events:
		mustOK(t, json.Unmarshal([]byte(line), &ev))
	case <-time.After(2 * time.Second):
		t.Fatal("missing app event")
	}
	id := ev.Params.ID
	if b.TakeAppCall(id, "wrong") != nil || b.TakeAppCall(id, "one")["threadId"] != "a" || b.TakeAppCall(id, "one") != nil || !b.AppCallActive(id, "one") {
		t.Fatal("invalid grant or replay")
	}
	mustOK(t, b.SetCodePawSkill(false))
	if b.AppCallActive(id, "one") || b.checkCodePawSkill() == nil {
		t.Fatal("remained enabled")
	}
	b.ReplyAppCall(id, "one", "late result", false)
	select {
	case raw := <-out:
		if strings.Contains(raw, "late result") || !strings.Contains(raw, `"isError":true`) {
			t.Fatal(raw)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("stale call")
	}
	mustOK(t, b.SetCodePawSkill(true))
	mustOK(t, b.checkCodePawSkill())
	if !strings.Contains(req(secret, "", "list_modules").Body.String(), `"isError":true`) {
		t.Fatal("grant revived")
	}
	c.mcpClosed("a")
	if req(secret, "", "list_modules").Code != 403 {
		t.Fatal("credential survived unload")
	}
}

func TestAppLargePayloadAndAttachmentGrant(t *testing.T) {
	b := testBoard(t, t.TempDir())
	events := make(chan string, 4)
	c := &client{done: make(chan struct{}), emit: func(line string) { events <- line }}
	b.rpc = c
	token, err := c.openReferenceTool(object{"codePawApp": true})
	mustOK(t, err)
	defer c.refs.server.Close()
	c.refs.grants[token] = &referenceGrant{app: "chat", dest: "a", closed: make(chan struct{})}
	path := filepath.Join(t.TempDir(), "note.txt")
	mustOK(t, os.WriteFile(path, []byte("note"), 0600))
	text := strings.Repeat("中", 52000)
	raw, err := json.Marshal(object{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": object{
		"name": "execute_action", "arguments": object{"module": "todos", "action": "create", "params": object{"title": text, "filePaths": []string{path}}},
	}})
	mustOK(t, err)
	call := func(endpoint, header, secret string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://"+c.refs.server.Addr+endpoint, strings.NewReader(string(raw)))
		r.Header.Set(header, secret)
		w := httptest.NewRecorder()
		c.serveReferences(w, r)
		return w
	}
	if w := call("/mcp", referenceHeader, token); w.Code != http.StatusRequestEntityTooLarge {
		t.Fatal(w.Code)
	}
	out := make(chan *httptest.ResponseRecorder, 1)
	go func() { out <- call("/app", appHeader, c.refs.appTokens[token]) }()
	var ev struct{ Params struct{ ID string } }
	select {
	case line := <-events:
		mustOK(t, json.Unmarshal([]byte(line), &ev))
	case <-time.After(3 * time.Second):
		t.Fatal("no app request")
	}
	id := ev.Params.ID
	if _, err := b.AppTodoAttachments(id, "chat", []string{"txt"}); err == nil {
		t.Fatal("unclaimed app call")
	}
	if b.TakeAppCall(id, "chat") == nil {
		t.Fatal("missing call")
	}
	if _, err := b.AppTodoAttachments(id, "foreign", []string{"txt"}); err == nil {
		t.Fatal("accepted wrong grant")
	}
	if _, err := b.AppReadSkillFolder(id, "chat"); err == nil {
		t.Fatal("used todo as skill import")
	}
	if err := b.AppSaveEditors(id, "chat"); err == nil {
		t.Fatal("used todo as editor grant")
	}
	files, err := b.AppTodoAttachments(id, "chat", []string{"txt"})
	mustOK(t, err)
	if len(files) != 1 || string(files[0].Data) != "note" {
		t.Fatal("missing text attachment")
	}
	b.ReplyAppCall(id, "chat", text, false)
	select {
	case w := <-out:
		if w.Code != 200 || !strings.Contains(w.Body.String(), text) {
			t.Fatal("long reply truncated")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("missing app reply")
	}
	if _, err := b.AppTodoAttachments(id, "chat", []string{"txt"}); err == nil {
		t.Fatal("closed app call")
	}
}

func TestAppSkillConfirmation(t *testing.T) {
	dir := t.TempDir()
	owner, other := testBoard(t, dir), testBoard(t, dir)
	var version int64
	check := func(enabled, confirm bool) {
		t.Helper()
		snapshot, err := other.WorkspaceChanges(version)
		mustOK(t, err)
		if snapshot.Version <= version || (snapshot.State["codepawSkill"] == "enabled") != enabled ||
			(snapshot.State["codepawConfirmation"] != "disabled") != confirm {
			t.Fatalf("unexpected built-in skill state %+v", snapshot.State)
		}
		version = snapshot.Version
	}
	check(true, true)
	mustOK(t, owner.SetCodePawConfirmation(false))
	check(true, false)
	mustOK(t, owner.SetCodePawSkill(false))
	check(false, false)
	mustOK(t, owner.SetCodePawConfirmation(true))
	check(false, true)
	mustOK(t, owner.SetCodePawConfirmation(false))
	mustOK(t, owner.ResetCodePawSkill())
	check(true, true)
}

func TestAppChatSelection(t *testing.T) {
	dir := t.TempDir()
	owner, other := testBoard(t, dir), testBoard(t, dir)
	check := func(a, b bool) {
		t.Helper()
		snapshot, err := other.WorkspaceChanges(0)
		mustOK(t, err)
		for id, want := range map[string]bool{"a": a, "b": b, "fork": false} {
			if (snapshot.State["codepawChat:"+id] == "enabled") != want || (other.checkCodePawChat(id) == nil) != want {
				t.Fatalf("unexpected chat selection for %q, want %t", id, want)
			}
		}
	}
	check(false, false)
	if owner.SetCodePawChat("", true) == nil || owner.SetCodePawChat("a:*", true) == nil {
		t.Fatal("accepted invalid thread")
	}
	mustOK(t, owner.SetCodePawChat("a", true))
	check(true, false)
	mustOK(t, owner.SetCodePawChat("b", true))
	mustOK(t, owner.SetCodePawConfirmation(false))
	check(true, true)
	mustOK(t, owner.SetCodePawChat("a", false))
	check(false, true)
	mustOK(t, owner.SetCodePawSkill(false))
	if other.SetCodePawChat("b", true) == nil {
		t.Fatal("enabled chat while skill disabled")
	}
	mustOK(t, owner.SetCodePawSkill(true))
	check(false, false)
}

func TestAppTaskScope(t *testing.T) {
	b := testBoard(t, t.TempDir())
	task := testTask(t, b)
	_, before, err := taskInputs(b.store.db, task)
	mustOK(t, err)
	task.AppAccess = "read"
	_, read, err := taskInputs(b.store.db, task)
	mustOK(t, err)
	task.AppAccess = "todos"
	_, write, err := taskInputs(b.store.db, task)
	mustOK(t, err)
	if before == read || write == read || write == before {
		t.Fatal("scope not signed")
	}
	task.AppAccess = "chat"
	if _, _, err = taskInputs(b.store.db, task); err == nil {
		t.Fatal("accepted chat authority")
	}
	mustOK(t, b.SetTimeZone("UTC", ""))
	task.AppAccess = "todos"
	mustOK(t, b.SaveTask(task, "整理待办", ""))
	task, err = getTask(b.store.db, task.ID)
	mustOK(t, err)
	if task.AppAccess != "todos" {
		t.Fatal("lost explicit permission")
	}
	if _, err = b.QueueReviewedTask(task.ID, "outdated"); err == nil {
		t.Fatal("stale revision accepted")
	}
	runID, err := b.QueueReviewedTask(task.ID, task.Revision)
	mustOK(t, err)
	mustOK(t, b.SetCodePawSkill(false))
	if _, err = b.ClaimTask(t.Context(), runID, task.Revision); err == nil {
		t.Fatal("disabled skill allowed in background")
	}
	run, err := getRun(b.store.db, runID)
	mustOK(t, err)
	if run.Status != "failed" {
		t.Fatal("failed run left in queue")
	}
}

// Exercise the installed app-server with an isolated CODEX_HOME and a local
// Responses stub. No model account or user threads are needed.
func TestAppLocalCodex(t *testing.T) {
	cli, err := findCodex()
	if err != nil {
		t.Skip("requires local Codex")
	}
	var requests, received atomic.Int32
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/responses" {
			http.NotFound(w, r)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		payload := string(raw)
		n := requests.Add(1)
		item := object{"type": "message", "role": "assistant", "id": fmt.Sprintf("m_%d", n), "content": []object{{"type": "output_text", "text": "done"}}, "phase": "final_answer"}
		if n == 1 || n == 3 {
			if !strings.Contains(payload, "mcp__codepaw_app") || !strings.Contains(payload, "list_modules") {
				t.Error("app tools missing")
			}
			item = object{"type": "function_call", "id": fmt.Sprintf("fc_app_%d", n), "call_id": fmt.Sprintf("call_app_%d", n), "name": "list_modules", "namespace": "mcp__codepaw_app", "arguments": "{}"}
		} else if strings.Contains(payload, fmt.Sprintf("CODEPAW_RESULT_%d", n/2)) {
			received.Store(n / 2)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		emit := func(kind string, data object) {
			data["type"] = kind
			body, _ := json.Marshal(data)
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", kind, body)
		}
		emit("response.created", object{"response": object{"id": "r"}})
		emit("response.output_item.added", object{"item": item, "output_index": 0})
		emit("response.output_item.done", object{"item": item, "output_index": 0})
		emit("response.completed", object{"response": object{"id": "r", "status": "completed", "output": []object{item}}})
	}))
	defer mock.Close()
	home := setMCPHome(t, fmt.Sprintf("model=\"gpt-5.4\"\nmodel_provider=\"localtest\"\nthread_unload_delay_secs=1\n[model_providers.localtest]\nname=\"test\"\nbase_url=%q\nwire_api=\"responses\"\n", mock.URL+"/v1"))
	t.Setenv("GIT_ALLOW_PROTOCOL", "file")
	cmd := exec.Command(cli, "app-server", "--stdio")
	cmd.Dir = home
	cmd.Env = codexEnv()
	events := make(chan string, 500)
	c, err := launch(cmd, func(line string) { events <- line })
	mustOK(t, err)
	defer c.stop()
	b := testBoard(t, t.TempDir())
	b.rpc = c
	ctx, cancel := context.WithTimeout(t.Context(), 35*time.Second)
	defer cancel()
	access := "workspace"
	call := func(method string, p object) string {
		p["access"] = access
		data, _ := json.Marshal(p)
		res, err := b.Request(ctx, method, string(data))
		mustOK(t, err)
		return res
	}
	var reply struct {
		Thread         struct{ ID string }
		Sandbox        struct{ Type string }
		ApprovalPolicy string
	}
	mustOK(t, json.Unmarshal([]byte(call("thread/start", object{"cwd": home, "codePawApp": true})), &reply))
	if reply.ApprovalPolicy != "on-request" {
		t.Fatalf("unexpected approval policy %q", reply.ApprovalPolicy)
	}
	// An isolated Windows profile may only allow read-only turns. Verify
	// the local MCP service works with that narrower file policy as well.
	switch reply.Sandbox.Type {
	case "readOnly":
		access = "read-only"
	case "workspaceWrite":
	default:
		t.Fatalf("unexpected sandbox %q", reply.Sandbox.Type)
	}
	t.Logf("requested workspace, running turns with %s", access)
	id := reply.Thread.ID
	round := int32(1)
	start := func() {
		call("turn/start", object{
			"threadId": id, "codePawAppGrant": fmt.Sprintf("grant-%d", round),
			"codePawAppContinue": round > 1,
			"input":              []object{{"type": "text", "text": fmt.Sprintf("exercise local service %d", round)}},
		})
	}
	start()
	mustOK(t, b.SetCodePawChat(id, true))
	for {
		select {
		case <-ctx.Done():
			t.Fatal("Codex app tool timeout")
		case raw := <-events:
			var msg struct {
				Method string
				Params struct{ ID, Grant string }
			}
			mustOK(t, json.Unmarshal([]byte(raw), &msg))
			switch msg.Method {
			case "codepaw/app":
				p := b.TakeAppCall(msg.Params.ID, msg.Params.Grant)
				if msg.Params.Grant != fmt.Sprintf("grant-%d", round) || p["threadId"] != id || p["tool"] != "list_modules" {
					t.Fatal(p)
				}
				b.ReplyAppCall(msg.Params.ID, msg.Params.Grant, fmt.Sprintf("CODEPAW_RESULT_%d", round), false)
			case "turn/completed":
				if received.Load() != round {
					t.Fatalf("missing result for turn %d", round)
				}
				c.mu.Lock()
				active := c.refs.grants[c.refs.tokens[id]] != nil
				c.mu.Unlock()
				if active {
					t.Fatal("retained app access")
				}
				if round == 1 {
					round++
					start()
					continue
				}
				mustOK(t, b.SetCodePawChat(id, false))
				_, err = b.Request(ctx, "turn/start", fmt.Sprintf(`{"threadId":%q,"access":"workspace","codePawAppContinue":true,"codePawAppGrant":"stale"}`, id))
				if err == nil || !strings.Contains(err.Error(), "CodePaw 已关闭") {
					t.Fatalf("unexpected result after chat opt-out: %v", err)
				}
				return
			case "error":
				t.Log(raw[:min(250, len(raw))])
			}
		}
	}
}
