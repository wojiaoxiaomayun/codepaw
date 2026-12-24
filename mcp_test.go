package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func setMCPHome(t *testing.T, cfg string) string {
	t.Helper()
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	mustOK(t, os.WriteFile(filepath.Join(home, "config.toml"), []byte(cfg), 0600))
	return home
}
func TestMCPImportsAndSkills(t *testing.T) {
	cfg := `[mcp_servers.example]
url = "http://localhost/mcp"
enabled_tools = ["read","find"]
[mcp_servers.example.http_headers]
Authorization = "Bearer never-store-this"
[mcp_servers.local]
command = "fake"
args = ["--secret","never-store-this"]
enabled = false
`
	home := setMCPHome(t, cfg)
	b := testBoard(t, t.TempDir())
	choices, err := b.ListMCPImports()
	mustOK(t, err)
	if len(choices) != 2 || choices[1].Enabled || choices[0].Transport != "http" {
		t.Fatal(choices)
	}
	if _, err = b.ImportMCP([]string{"local", "gone"}, ""); err == nil {
		t.Fatal("accepted stale import")
	}
	id, err := b.ImportMCP([]string{"example", "local"}, "")
	mustOK(t, err)
	if _, err = b.ImportMCP([]string{"example"}, ""); err == nil {
		t.Fatal("duplicate")
	}
	if _, _, err = b.mcpConfig(nil); !errors.Is(err, errConflict) {
		t.Fatal("missing profile silently restored global services")
	}
	raw, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	snapshot, _ := json.Marshal(raw)
	if strings.Contains(string(snapshot), "never-store-this") {
		t.Fatal("credential leaked")
	}
	if string(getSkillFile(t, home, "config.toml")) != cfg {
		t.Fatal("source was edited")
	}
	r := latestResource(t, b, id)
	r.MCP.Tools = []string{"read", "find", "write"}
	r.MCP.Allowed = []string{"read", "find"}
	mustOK(t, b.SaveResource(r))
	all, err := b.store.mcpResources()
	mustOK(t, err)
	plan := map[string]mcpChoice{}
	for k, s := range all {
		plan[k] = mcpChoice{Revision: s.Revision}
	}
	off, _, err := b.mcpConfig(plan)
	mustOK(t, err)
	if off["mcp_servers.example.enabled"] != false || off["mcp_servers.local.enabled"] != false {
		t.Fatal(off)
	}
	plan[id] = mcpChoice{Revision: all[id].Revision, Enabled: true, Tools: []string{"read"}}
	on, _, err := b.mcpConfig(plan)
	mustOK(t, err)
	if on["mcp_servers.example.enabled"] != true || !slices.Equal(on["mcp_servers.example.enabled_tools"].([]string), []string{"read"}) {
		t.Fatal(on)
	}
	plan[id] = mcpChoice{Revision: all[id].Revision, Enabled: true, Tools: []string{"write"}}
	if _, _, err = b.mcpConfig(plan); err == nil {
		t.Fatal("widened tool policy")
	}
	skill := sampleSkill()
	skill.Refs = []string{id}
	skill.MCPTools = map[string][]string{id: {"read"}}
	mustOK(t, b.SaveResource(skill))
	if b.DeleteResource(id, all[id].Revision) == nil {
		t.Fatal("deleted active dependency")
	}
	mustOK(t, b.SaveResource(resource{ID: "ordinary", Name: "ordinary", Refs: []string{id, skill.ID}}))
	task := testTask(t, b)
	task.Refs = []string{skill.ID}
	deps, pre, err := taskInputs(b.store.db, task)
	mustOK(t, err)
	if len(deps) != 2 {
		t.Fatal(deps)
	}
	mustOK(t, os.WriteFile(filepath.Join(home, "config.toml"), []byte(strings.ReplaceAll(cfg, "localhost", "127.0.0.1")), 0600))
	_, post, err := taskInputs(b.store.db, task)
	mustOK(t, err)
	if pre == post {
		t.Fatal("external MCP change silently approved")
	}
	mustOK(t, os.Remove(filepath.Join(home, "config.toml")))
	if _, _, err = taskInputs(b.store.db, task); !errors.Is(err, errConfirmTask) {
		t.Fatal(err)
	}
}

func TestMCPManualConfig(t *testing.T) {
	setMCPHome(t, "")
	b := testBoard(t, t.TempDir())
	r := resource{ID: uuid.NewString(), Kind: "MCP", Name: "本地", MCP: &mcpSpec{Transport: "stdio", Command: "example", Args: []string{"--flag", "path with spaces"}, EnvVars: []string{"API_TOKEN"}}}
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, r.ID)
	cfg, _, err := b.mcpConfig(map[string]mcpChoice{r.ID: {Revision: r.Revision, Enabled: true}})
	mustOK(t, err)
	def := cfg["mcp_servers."+mcpName(r)].(object)
	if def["command"] != "example" || def["args"].([]string)[1] != "path with spaces" {
		t.Fatal(def)
	}
	r.MCP.EnvVars = []string{"API_TOKEN=plain"}
	if b.SaveResource(r) == nil {
		t.Fatal("accepted literal")
	}
	r.MCP = &mcpSpec{Transport: "http", URL: "https://user:secret@localhost/mcp"}
	if b.SaveResource(r) == nil {
		t.Fatal("accepted inline credentials")
	}
}

func TestMCPTaskSnapshot(t *testing.T) {
	setMCPHome(t, "")
	b := testBoard(t, t.TempDir())
	mustOK(t, b.SetTimeZone("UTC", ""))
	r := resource{ID: uuid.NewString(), Kind: "MCP", Name: "资料", MCP: &mcpSpec{
		Transport: "http", URL: "https://private.example/mcp", TokenEnv: "PRIVATE_AUTH",
		Tools: []string{"read", "write"},
	}}
	mustOK(t, b.SaveResource(r))
	skill := sampleSkill()
	skill.Refs = []string{r.ID}
	skill.MCPTools = map[string][]string{r.ID: {"read"}}
	mustOK(t, b.SaveResource(skill))
	task := testTask(t, b)
	task.Refs = []string{skill.ID}
	mustOK(t, b.SaveTask(task, "核对资料", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	id, err := b.QueueTask(task.ID, "")
	mustOK(t, err)
	claim, err := b.ClaimTask(t.Context(), id, task.Revision)
	mustOK(t, err)
	var snapshot string
	mustOK(t, b.store.db.QueryRow("SELECT snapshot FROM task_runs WHERE id=?", id).Scan(&snapshot))
	if strings.Contains(snapshot, "private.example") || strings.Contains(snapshot, "PRIVATE_AUTH") {
		t.Fatal("persisted connection details")
	}
	if len(claim.Resources) != 2 || claim.Resources[1].ID != r.ID || claim.Resources[1].MCP == nil ||
		!slices.Equal(claim.Resources[0].MCPTools[r.ID], []string{"read"}) {
		t.Fatal("missing service or tool selection")
	}
}

func TestResourceSkillAndServiceLinks(t *testing.T) {
	setMCPHome(t, "")
	b := testBoard(t, t.TempDir())
	server := resource{ID: uuid.NewString(), Kind: "MCP", Name: "资料", MCP: &mcpSpec{
		Transport: "http", URL: "https://example.test/mcp", Tools: []string{"read", "write"},
	}}
	mustOK(t, b.SaveResource(server))
	skill := sampleSkill()
	skill.Refs = []string{server.ID}
	skill.MCPTools = map[string][]string{server.ID: {"read"}}
	mustOK(t, b.SaveResource(skill))
	mustOK(t, b.SaveResource(resource{ID: "bundle", Name: "资料模板", Refs: []string{skill.ID}}))
	mustOK(t, b.SaveResource(resource{ID: "outer", Name: "整理", Refs: []string{"bundle"}}))
	task := taskDefinition{Refs: []string{"outer"}}
	before, hash, err := taskInputs(b.store.db, task)
	mustOK(t, err)
	if len(before) != 4 || before[2].ID != skill.ID || before[3].ID != server.ID {
		t.Fatal("nested skill or service missing")
	}
	bundle := latestResource(t, b, "bundle")
	bundle.Refs = append(bundle.Refs, server.ID)
	mustOK(t, b.SaveResource(bundle))
	after, updated, err := taskInputs(b.store.db, task)
	mustOK(t, err)
	if len(after) != 4 || hash == updated {
		t.Fatal("direct service link duplicated a service or silently extended a task grant")
	}
	saved := latestResource(t, b, skill.ID)
	if b.DeleteResource(saved.ID, saved.Revision) == nil {
		t.Fatal("deleted a referenced skill")
	}
	mustOK(t, b.SaveResource(resource{ID: "plain", Name: "正文"}))
	saved.Refs, saved.MCPTools = []string{"plain"}, nil
	if b.SaveResource(saved) == nil {
		t.Fatal("skill accepted a non-service dependency")
	}
}

func TestMCPLocalSwitch(t *testing.T) {
	cli, err := findCodex()
	if err != nil {
		t.Skip("requires Codex")
	}
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.URL.Path == "/json-import" && req.Header.Get("X-Example-Key") != "local-test" {
			http.Error(w, "missing imported header", http.StatusForbidden)
			return
		}
		if req.URL.Path == "/v1/responses" {
			w.Header().Set("Content-Type", "text/event-stream")
			emit := func(event string, data object) {
				data["type"] = event
				payload, _ := json.Marshal(data)
				fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, payload)
			}
			answer := object{"type": "message", "id": "m", "role": "assistant", "phase": "final_answer", "content": []object{{"type": "output_text", "text": "ok"}}}
			emit("response.created", object{"response": object{"id": "r"}})
			emit("response.output_item.added", object{"item": answer, "output_index": 0})
			emit("response.output_item.done", object{"item": answer, "output_index": 0})
			emit("response.completed", object{"response": object{"id": "r", "status": "completed", "output": []object{answer}}})
			return
		}
		if req.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var msg envelope
		if json.NewDecoder(req.Body).Decode(&msg) != nil {
			w.WriteHeader(400)
			return
		}
		if len(msg.ID) == 0 {
			w.WriteHeader(202)
			return
		}
		result := object{}
		switch msg.Method {
		case "initialize":
			result = object{"protocolVersion": "2025-06-18", "capabilities": object{"tools": object{}}, "serverInfo": object{"name": "example", "version": "1.0"}}
		case "tools/list":
			tools := []object{}
			for _, name := range []string{"read", "write"} {
				tools = append(tools, object{"name": name, "description": "test", "inputSchema": object{"type": "object", "properties": object{}}})
			}
			result = object{"tools": tools}
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(object{"jsonrpc": "2.0", "id": msg.ID, "result": result})
	}))
	defer mock.Close()
	home := setMCPHome(t, fmt.Sprintf("model=\"gpt-5.4\"\nmodel_provider=\"localtest\"\nthread_unload_delay_secs = 1\n[model_providers.localtest]\nname=\"test\"\nbase_url=%q\nwire_api=\"responses\"\n[mcp_servers.example]\nurl=%q\nenabled=false\n", mock.URL+"/v1", mock.URL))
	t.Setenv("GIT_ALLOW_PROTOCOL", "file")
	cmd := exec.Command(cli, "app-server", "--stdio")
	cmd.Dir = home
	cmd.Env = codexEnv()
	done := make(chan struct{}, 2)
	c, err := launch(cmd, func(line string) {
		var msg envelope
		if json.Unmarshal([]byte(line), &msg) == nil && msg.Method == "turn/completed" {
			done <- struct{}{}
		}
	})
	mustOK(t, err)
	defer c.stop()
	b := testBoard(t, t.TempDir())
	b.rpc = c
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	id, err := b.ImportMCP([]string{"example"}, "")
	mustOK(t, err)
	r := latestResource(t, b, id)
	tools, err := b.ProbeMCP(ctx, id, r.Revision)
	mustOK(t, err)
	if !slices.Equal(tools, []string{"read", "write"}) {
		t.Fatal(tools)
	}
	r.MCP.Tools = tools
	mustOK(t, b.SaveResource(r))
	r = latestResource(t, b, id)
	call := func(thread string, on bool) string {
		params := object{"cwd": home, "access": "read-only", "codePawMcp": map[string]mcpChoice{id: {Revision: r.Revision, Enabled: on, Tools: []string{"read"}}}}
		method := "thread/start"
		if thread != "" {
			params["threadId"] = thread
			method = "thread/resume"
		}
		data, _ := json.Marshal(params)
		raw, err := b.Request(ctx, method, string(data))
		mustOK(t, err)
		var res struct{ Thread struct{ ID string } }
		mustOK(t, json.Unmarshal([]byte(raw), &res))
		if thread != "" && res.Thread.ID != thread {
			t.Fatal("lost thread")
		}
		if thread == "" {
			data, _ := json.Marshal(object{"threadId": res.Thread.ID, "access": "read-only", "input": []object{{"type": "text", "text": "mock"}}})
			_, err = b.Request(ctx, "turn/start", string(data))
			mustOK(t, err)
			select {
			case <-done:
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
		}
		return res.Thread.ID
	}
	check := func(thread string, enabled bool) {
		raw, err := c.call(ctx, "mcpServerStatus/list", object{"threadId": thread, "detail": "toolsAndAuthOnly"})
		mustOK(t, err)
		var page struct {
			Data []struct {
				Name  string
				Tools map[string]any
			}
		}
		mustOK(t, json.Unmarshal(raw, &page))
		found, refs := false, false
		for _, v := range page.Data {
			if v.Name == "example" {
				if _, writes := v.Tools["write"]; writes {
					t.Fatal("leaked write tool")
				}
				_, found = v.Tools["read"]
			}
			if v.Name == "codepaw_refs" {
				_, refs = v.Tools[referenceTool]
			}
		}
		if found != enabled || !refs {
			t.Fatalf("enabled=%v found=%v refs=%v", enabled, found, refs)
		}
	}
	a := call("", true)
	other := call("", false)
	check(a, true)
	check(other, false)
	check(call(a, false), false)
	check(call(other, true), true)
	raw := fmt.Sprintf(`{"name":"imported","url":%q,"headers":{"X-Example-Key":"local-test"}}`, mock.URL+"/json-import")
	imported, err := b.ImportMCPJSON(raw, []string{"imported"}, "")
	mustOK(t, err)
	names, err := b.ProbeMCP(ctx, imported, latestResource(t, b, imported).Revision)
	mustOK(t, err)
	if !slices.Equal(names, tools) {
		t.Fatal("could not use encrypted JSON connection", names)
	}
}
