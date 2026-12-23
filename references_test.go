package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestReferenceText(t *testing.T) {
	if got := referencePrompt("继续解释\n\n[引用回复]\n> 之前的内容\n用户评论：这里呢？\n[/引用回复]"); got != "继续解释" {
		t.Fatal(got)
	}
	var page referencePage
	err := json.Unmarshal([]byte(`{"data":[{"id":"second","items":[
 {"type":"userMessage","content":[{"type":"text","text":"# Files mentioned by the user:\r\nHIDDEN_PATH\r\n## My request:\r\n项目问题\n\n[文本附件 \"demo.txt\"]\nHIDDEN_FILE\n[/文本附件]\nHIDDEN_TAIL"},{"type":"image","url":"HIDDEN_URL"},{"type":"localImage","path":"HIDDEN_LOCAL"}]},
 {"type":"reasoning","summary":["HIDDEN_SUMMARY"],"content":["HIDDEN_THOUGHT"]},
 {"type":"agentMessage","text":"HIDDEN_STATUS","phase":"commentary"},
 {"type":"commandExecution","aggregatedOutput":"HIDDEN_COMMAND"},
 {"type":"mcpToolCall","result":{"content":[{"type":"text","text":"HIDDEN_PREVIOUS_READ"}]}},
 {"type":"agentMessage","text":"Answer","phase":"final_answer"}]},
 {"id":"first","items":[
 {"type":"userMessage","content":[{"type":"text","text":"早期问题\n\n[引用会话 \"old\"]\n会话 ID：HIDDEN_ID\n> HIDDEN_HISTORY\n[/引用会话]"}]},
 {"type":"agentMessage","text":"答复"}]}]}`), &page)
	if err != nil {
		t.Fatal(err)
	}
	if got := page.text(""); got != "[turn second]\n用户：项目问题\nCodex：Answer\n\n[turn first]\n用户：早期问题\nCodex：答复" {
		t.Fatal(got)
	}
	if got := page.text("answer"); got != "[turn second]\n用户：项目问题\nCodex：Answer" {
		t.Fatal(got)
	}
}

func TestReferencePagination(t *testing.T) {
	long := "匹配" + strings.Repeat("中文🙂", 7000)
	fetch := func(p object) (referencePage, error) {
		if p["threadId"] != "src" || p["itemsView"] != "full" || p["sortDirection"] != "desc" || p["limit"] != 1 {
			t.Fatal(p)
		}
		var page referencePage
		var num int
		if cursor, ok := p["cursor"].(string); ok {
			if _, err := fmt.Sscanf(cursor, "page-%d", &num); err != nil {
				t.Fatal(err)
			}
		}
		body, next := "other", fmt.Sprintf("page-%d", num+1)
		if num == 9 {
			body = long
		}
		if num == 10 {
			body, next = "匹配结尾", ""
		}
		payload, _ := json.Marshal(object{"nextCursor": next, "data": []object{{"id": fmt.Sprint(num), "items": []object{{"type": "agentMessage", "text": body}}}}})
		err := json.Unmarshal(payload, &page)
		return page, err
	}
	args := referenceArgs{ThreadID: "src", Query: "匹配", Limit: 1}
	var collected strings.Builder
	for i := 0; i < 7; i++ {
		data, err := readReferencePage(args, fetch)
		if err != nil {
			t.Fatal(err)
		}
		var result struct{ Text, NextCursor string }
		if json.Unmarshal([]byte(data), &result) != nil || len([]rune(result.Text)) > referenceChunk {
			t.Fatal("invalid chunk")
		}
		if i == 0 {
			if result.Text != "" || result.NextCursor == "" {
				t.Fatal("search should continue after a bounded scan")
			}
			wrong := args
			wrong.Query = "different"
			wrong.Cursor = result.NextCursor
			if _, err := readReferencePage(wrong, fetch); err == nil {
				t.Fatal("accepted incompatible cursor")
			}
		}
		collected.WriteString(result.Text)
		args.Cursor = result.NextCursor
		if args.Cursor == "" {
			break
		}
	}
	if args.Cursor != "" || collected.String() != "[turn 9]\nCodex："+long+"[turn 10]\nCodex：匹配结尾" {
		t.Fatal("gap or duplicate in paged output")
	}
}

func TestReferenceIsolation(t *testing.T) {
	c := &client{}
	a, err := c.openReferenceTool(object{})
	if err != nil {
		t.Fatal(err)
	}
	defer c.refs.server.Close()
	b, err := c.openReferenceTool(object{})
	if err != nil || a == b {
		t.Fatal("missing per-thread credentials")
	}
	c.refs.tokens["one"] = a
	c.refs.tokens["two"] = b
	c.refs.grants[a] = &referenceGrant{sources: map[string]bool{"src": true}}
	c.refs.grants[b] = &referenceGrant{sources: map[string]bool{"different": true}}
	checkDenied := func(token, origin string, status int) {
		t.Helper()
		req := httptest.NewRequest("POST", "http://"+c.refs.server.Addr+"/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read_referenced_thread","arguments":{"threadId":"src"}}}`))
		req.Header.Set(referenceHeader, token)
		req.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		c.serveReferences(w, req)
		if w.Code != status || (w.Code == http.StatusOK && !strings.Contains(w.Body.String(), `"isError":true`)) {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	checkDenied("", "", 403)
	checkDenied(a, "https://example.com", 403)
	checkDenied(b, "", 200)
	c.clearReferences("one")
	checkDenied(a, "", 200)
	if !c.refs.grants[b].sources["different"] {
		t.Fatal("unrelated grant cleared")
	}
	for _, id := range []string{"one", "", "src\nbad", "../../other"} {
		if _, err := c.referenceRequest(context.Background(), "turn/start", object{"threadId": "one", "codePawReferenceIds": []any{id}}); err == nil {
			t.Fatal("accepted", id)
		}
	}
}
