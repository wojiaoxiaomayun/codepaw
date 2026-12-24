package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMCPJSONFormats(t *testing.T) {
	b := testBoard(t, t.TempDir())
	for _, raw := range []string{
		`{"mcpServers":{"docs":{"type":"http","url":"https://example.org/mcp"}}}`,
		`{"mcp_servers":{"docs":{"url":"https://example.org/mcp"}}}`,
		`{"servers":{"docs":{"type":"streamable-http","url":"https://example.org/mcp"}},"inputs":[]}`,
		`{"docs":{"serverUrl":"https://example.org/mcp"}}`,
		`{"name":"docs","url":"https://example.org/mcp"}`,
	} {
		preview, err := b.PreviewMCPJSON("\ufeff" + raw)
		mustOK(t, err)
		if len(preview) != 1 || preview[0].Name != "docs" || preview[0].Problem != "" || preview[0].Target != "example.org" {
			t.Fatalf("%+v", preview)
		}
	}
	for _, raw := range []string{`[]`, `null`, `{"mcpServers":{}}`, `{"a":1,"a":2}`, `{"docs":{"command":"fake","command":"bad"}}`, `{not-json`} {
		if _, err := b.PreviewMCPJSON(raw); err == nil {
			t.Fatal("invalid JSON accepted", raw)
		}
	}
	for _, raw := range []string{
		`{"command":"node","url":"http://example.org"}`, `{"command":"node","args":"bad"}`,
		`{"url":"http://user:secret@localhost"}`, `{"type":"sse","url":"https://localhost"}`,
		`{"command":"node","env":{"BAD NAME":"value"}}`, `{"command":"node","enabled_tools":[]}`,
		`{"command":"fake","unrecognized":true}`,
	} {
		rows, err := b.PreviewMCPJSON(raw)
		if err == nil && (len(rows) != 1 || rows[0].Problem == "") {
			t.Fatal("invalid service accepted", raw)
		}
	}
}

func TestMCPJSONSelection(t *testing.T) {
	b := testBoard(t, t.TempDir())
	raw := `{"mcpServers":{
 "local":{"command":"node","args":["path with spaces","--mock"],"env":{"TOKEN":"${env:TOKEN}"},"enabled":true,"autoApprove":["exec"]},
 "remote":{"url":"https://example.org/mcp","headers":{"Authorization":"Bearer ${env:TOKEN}"}},
 "invalid":{"command":1}}}`
	rows, err := b.PreviewMCPJSON(raw)
	mustOK(t, err)
	if len(rows) != 3 || rows[0].Problem == "" || rows[1].Problem != "" || rows[2].Problem != "" {
		t.Fatalf("%+v", rows)
	}
	all, err := b.store.mcpResources()
	mustOK(t, err)
	if len(all) != 0 {
		t.Fatal("preview saved a resource")
	}
	id, err := b.ImportMCPJSON(raw, []string{"local"}, "")
	mustOK(t, err)
	r := latestResource(t, b, id)
	if r.MCP.Global || r.MCP.Locked || r.MCP.Command != "node" || r.MCP.Args[0] != "path with spaces" || r.MCP.EnvVars[0] != "TOKEN" {
		t.Fatal(r.MCP)
	}
	for _, names := range [][]string{{"remote", "local"}, {"invalid"}, {"remote", "missing"}, {"remote", "remote"}, nil} {
		if _, err = b.ImportMCPJSON(raw, names, ""); err == nil {
			t.Fatal("accepted bad batch")
		}
	}
	all, err = b.store.mcpResources()
	mustOK(t, err)
	if len(all) != 1 {
		t.Fatal("partial import")
	}
	id, err = b.ImportMCPJSON(raw, []string{"remote"}, "")
	mustOK(t, err)
	if latestResource(t, b, id).MCP.TokenEnv != "TOKEN" {
		t.Fatal("missing token reference")
	}
}

func TestMCPJSONProtected(t *testing.T) {
	b := testBoard(t, t.TempDir())
	setMCPHome(t, "")
	raw := `{"mcpServers":{
 "remote":{"url":"https://example.org/private-path","headers":{"Authorization":"Bearer hidden-value"},"enabled_tools":["find"]},
 "local":{"command":"node","args":["--key","hidden-arg"],"env":{"TOKEN":"hidden-env"}}}}`
	rows, err := b.PreviewMCPJSON(raw)
	mustOK(t, err)
	preview, _ := json.Marshal(rows)
	if len(rows) != 2 || !rows[0].Locked || !rows[1].Locked || strings.Contains(string(preview), "hidden-") || strings.Contains(string(preview), "private-path") {
		t.Fatal("unexpected preview")
	}
	_, err = b.ImportMCPJSON(raw, []string{"local", "remote"}, "")
	mustOK(t, err)
	snap, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	if len(snap.Records["resources"]) != 2 {
		t.Fatal("missing resources")
	}
	for _, body := range snap.Records["resources"] {
		if strings.Contains(string(body), "protected") || strings.Contains(string(body), "hidden-") {
			t.Fatal("webview received private data")
		}
		var r resource
		mustOK(t, json.Unmarshal(body, &r))
		r.Favorite = true
		r.MCP.URL = "https://wrong.example.org"
		mustOK(t, b.SaveResource(r))
	}
	resources, err := b.store.mcpResources()
	mustOK(t, err)
	for _, r := range resources {
		data, _ := json.Marshal(r)
		if !r.Favorite || !r.MCP.Locked || r.MCP.Protected == "" || strings.Contains(string(data), "hidden-") {
			t.Fatal("unsafe edit")
		}
		cfg, _, err := b.mcpConfig(map[string]mcpChoice{r.ID: {Revision: r.Revision, Enabled: true}})
		mustOK(t, err)
		def := cfg["mcp_servers."+mcpName(r)].(object)
		if r.Name == "remote" {
			if def["url"] != "https://example.org/private-path" || def["http_headers"].(map[string]any)["Authorization"] != "Bearer hidden-value" || def["enabled_tools"].([]string)[0] != "find" {
				t.Fatal("incorrect HTTP config")
			}
		} else if def["env"].(map[string]any)["TOKEN"] != "hidden-env" {
			t.Fatal("missing env")
		}
		r.ID = "different"
		if _, err := openMCPConnection(r); err == nil {
			t.Fatal("accepted copied credential")
		}
	}
}
