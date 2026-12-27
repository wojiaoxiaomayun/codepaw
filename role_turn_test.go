package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRoleTurnComposition(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	mustOK(t, b.SaveResource(resource{ID: "long", Name: "热力图", Text: "按需正文 {{需求}}\n" + strings.Repeat("甲", 130000), Refs: []string{"c"}, Params: []parameter{{Name: "需求", Kind: "text", Required: true}}}))
	r.Groups[1].Members = []string{"long"}
	r.Groups[0], r.Groups[1] = r.Groups[1], r.Groups[0]
	var err error
	r.Revision, err = b.SaveRole(r)
	mustOK(t, err)
	req := roleTurnRequest{ID: r.ID, Revision: r.Revision, Refs: []string{"b"}}
	p, err := b.PreviewRoleTurn(req)
	mustOK(t, err)
	if len(p.Demand) != 1 || len(p.Fields) != 2 || strings.Contains(p.Text, "按需正文") || p.Problem != "" || strings.Count(p.Text, "关联正文") != 1 || strings.Count(p.Text, "第二份") != 1 || !strings.Contains(p.Text, "从 Styles 挑选，重点阅读 Cue") {
		t.Fatal(p.Text[:min(400, len(p.Text))])
	}
	req.Stamp = p.Stamp
	if _, err = b.roleTurn(req, true); err == nil {
		t.Fatal("missing required demand parameter")
	}
	req.Values = paramValues{"需求": "订单"}
	p, err = b.PreviewRoleTurn(req)
	mustOK(t, err)
	req.Stamp = p.Stamp
	read := req
	read.Read = p.Demand[0].Key
	body, err := b.PreviewRoleTurn(read)
	mustOK(t, err)
	if !strings.HasPrefix(body.Body, "按需正文 订单") {
		t.Fatal("preview failed")
	}
	first := object{"type": "text", "text": "用户任务"}
	params := object{"codePawRole": req, "input": []any{first, object{"type": "skill", "path": "test"}}}
	mustOK(t, b.prepareRoleTurn(params))
	text := first["text"].(string)
	if !strings.HasPrefix(text, "用户任务\n\n[文本附件") || !strings.Contains(text, "角色 · Atlas · ") || !strings.Contains(text, "核对 2026-10-01 及 订单") || strings.Contains(text, "按需正文") || len(params["input"].([]any)) != 2 {
		t.Fatal(text[:min(len(text), 500)])
	}
	docs := params["codePawRole"].(roleDocuments)
	next, err := b.roleTurn(req, true)
	mustOK(t, err)
	for key := range docs {
		if !strings.Contains(text, key) || next.documents[key].Name != "" {
			t.Fatal("turn keys reused")
		}
	}
	explicit := req
	explicit.Refs = []string{"long"}
	p, err = b.PreviewRoleTurn(explicit)
	mustOK(t, err)
	if len(p.Demand) != 0 || !strings.Contains(p.Problem, "消息附件") {
		t.Fatal("missing direct limit", p.Problem)
	}
	explicit.Stamp = p.Stamp
	if _, err = b.roleTurn(explicit, true); err == nil {
		t.Fatal("oversized message allowed")
	}
	item := latestResource(t, b, "long")
	item.Text = "新版本"
	mustOK(t, b.SaveResource(item))
	if _, err = b.roleTurn(req, true); err == nil {
		t.Fatal("accepted stale preview")
	}
	for _, doc := range docs {
		if !strings.HasPrefix(doc.Text, "按需正文 订单") {
			t.Fatal("mutated a running turn")
		}
	}
}

func TestRoleReferenceScope(t *testing.T) {
	c := &client{done: make(chan struct{})}
	docs := roleDocuments{"only-this-turn": {Name: "资料 A", Text: strings.Repeat("字", 12000) + "末尾"}}
	if _, err := c.referenceRequest(context.Background(), "turn/start", object{"threadId": "one", "codePawRole": docs}); err == nil {
		t.Fatal("accepted unavailable reader")
	}
	token, err := c.openReferenceTool(object{})
	mustOK(t, err)
	defer c.refs.server.Close()
	other, err := c.openReferenceTool(object{})
	mustOK(t, err)
	c.refs.tokens["one"] = token
	c.refs.grants[token] = &referenceGrant{documents: docs, closed: make(chan struct{})}
	c.refs.grants[other] = &referenceGrant{}
	check := func(credential, args string, want bool, contains string) {
		t.Helper()
		req := httptest.NewRequest("POST", "http://"+c.refs.server.Addr+"/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read_role_resource","arguments":`+args+`}}`))
		req.Header.Set(referenceHeader, credential)
		w := httptest.NewRecorder()
		c.serveReferences(w, req)
		var reply struct {
			Result struct {
				IsError bool
				Content []struct{ Text string }
			}
		}
		mustOK(t, json.Unmarshal(w.Body.Bytes(), &reply))
		if reply.Result.IsError == want || len(reply.Result.Content) != 1 || !strings.Contains(reply.Result.Content[0].Text, contains) {
			t.Fatal("unexpected resource access", args)
		}
	}
	const valid = `{"key":"only-this-turn"}`
	check(token, valid, true, `"nextOffset":12000`)
	check(token, `{"key":"only-this-turn","offset":12000}`, true, "末尾")
	check(token, `{"key":"unknown"}`, false, "")
	check(token, `{"key":"only-this-turn","path":"C:/temp"}`, false, "")
	check(token, `{"key":"only-this-turn","offset":-1}`, false, "")
	check(other, valid, false, "")
	c.clearReferences("one")
	check(token, valid, false, "")
	c.refs.grants[token] = &referenceGrant{documents: docs}
	close(c.done)
	check(token, valid, false, "")
}

func TestRoleBindings(t *testing.T) {
	b := testBoard(t, t.TempDir())
	r := roleFixture(t, b)
	mustOK(t, b.BindThreadRole("thread-1", r.ID, "订单页"))
	snap, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	if len(snap.Records["threadRoles"]) != 1 {
		t.Fatal("missing thread role")
	}
	if err = b.DeleteRole(r.ID, r.Revision); err == nil || !strings.Contains(err.Error(), "订单页") {
		t.Fatal(err)
	}
	mustOK(t, b.BindThreadRole("thread-1", "", ""))
	mustOK(t, b.SaveRecovery(`{"initial":{"text":""},"panes":[{"title":"审核","draft":{"text":""},"queue":[{"text":"任务","role":{"id":"atlas"}}]}]}`))
	if err = b.DeleteRole(r.ID, r.Revision); err == nil || !strings.Contains(err.Error(), "审核") {
		t.Fatal(err)
	}
	mustOK(t, b.SaveRecovery(`{"initial":{"text":""},"panes":[]}`))
	mustOK(t, b.DeleteRole(r.ID, r.Revision))
}
