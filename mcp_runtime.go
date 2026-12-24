package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"time"
)

type mcpChoice struct {
	Revision string   `json:"revision"`
	Enabled  bool     `json:"enabled"`
	Tools    []string `json:"tools"`
}

func (s *workspaceStore) mcpResources() (map[string]resource, error) {
	rows, err := s.db.Query("SELECT body FROM resources WHERE body->>'kind'='MCP'")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := map[string]resource{}
	for rows.Next() {
		var data string
		if err := rows.Scan(&data); err != nil {
			return nil, err
		}
		var r resource
		if json.Unmarshal([]byte(data), &r) != nil || r.MCP == nil {
			return nil, errors.New("无法读取 MCP 服务")
		}
		result[r.ID] = r
	}
	return result, rows.Err()
}

// The webview supplies IDs and tool names only. Resolve commands and connection
// settings from saved resources, never from a draft or user message.
func (b *Board) mcpConfig(raw any) (object, string, error) {
	if raw == nil {
		// A stale workspace must not silently fall back to Codex's enabled
		// servers after another window imports one or changes the defaults.
		b.storeMu.Lock()
		s := b.store
		b.storeMu.Unlock()
		if s != nil {
			var managed bool
			if err := s.db.QueryRow("SELECT EXISTS(SELECT 1 FROM resources WHERE body->>'kind'='MCP' AND (body->>'$.mcp.source' IS NOT NULL OR body->>'$.mcp.global'=1))").Scan(&managed); err != nil {
				return nil, "", err
			}
			if managed {
				return nil, "", errConflict
			}
		}
		return nil, "", nil
	}
	data, err := json.Marshal(raw)
	var choices map[string]mcpChoice
	if err != nil || json.Unmarshal(data, &choices) != nil {
		return nil, "", errors.New("MCP 选择无效")
	}
	s, err := b.library()
	if err != nil {
		return nil, "", err
	}
	resources, err := s.mcpResources()
	if err != nil {
		return nil, "", err
	}
	servers, err := codexMCP()
	if err != nil {
		return nil, "", err
	}
	cfg := object{}
	for id, choice := range choices {
		r, ok := resources[id]
		if !ok || choice.Revision != r.Revision {
			return nil, "", errConflict
		}
		if err = configureMCP(cfg, r, servers, choice.Enabled, choice.Tools, false); err != nil {
			return nil, "", err
		}
	}
	for id, r := range resources {
		if _, ok := choices[id]; !ok && (r.MCP.Source != "" || r.MCP.Global) {
			return nil, "", errConflict
		}
	}
	return cfg, digest(data), nil
}

func (c *client) mcpClosed(id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.mcpProfiles, id)
	if done := c.mcpClosing[id]; done != nil {
		close(done)
		delete(c.mcpClosing, id)
	}
	if token := c.refs.tokens[id]; token != "" {
		c.clearReferences(id)
		delete(c.refs.appTokens, token)
		delete(c.refs.grants, token)
		delete(c.refs.tokens, id)
	}
}

// Resuming a still-loaded thread ignores MCP config changes. Wait for the
// confirmed unload, without restarting the app-server or other threads.
func (c *client) releaseMCP(ctx context.Context, id string) error {
	c.mu.Lock()
	if _, known := c.mcpProfiles[id]; !known {
		c.mu.Unlock()
		return nil
	}
	if c.active[id] {
		c.mu.Unlock()
		return errors.New("请等待本轮结束后再切换 MCP")
	}
	ch := c.mcpClosing[id]
	fresh := ch == nil
	if fresh {
		ch = make(chan struct{})
		if c.mcpClosing == nil {
			c.mcpClosing = map[string]chan struct{}{}
		}
		c.mcpClosing[id] = ch
	}
	c.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	if fresh {
		data, err := c.call(ctx, "thread/unsubscribe", object{"threadId": id})
		var ack struct{ Status string }
		if err != nil || json.Unmarshal(data, &ack) != nil {
			c.mu.Lock()
			if c.mcpClosing[id] == ch {
				delete(c.mcpClosing, id)
			}
			c.mu.Unlock()
			return errors.New("无法卸载当前会话的 MCP，请重试")
		}
		if ack.Status == "notLoaded" {
			c.mcpClosed(id)
		}
	}
	select {
	case <-ch:
		return nil
	case <-c.done:
		return errors.New("Codex 已断开")
	case <-ctx.Done():
		c.mu.Lock()
		if c.mcpClosing[id] == ch {
			delete(c.mcpClosing, id)
		}
		c.mu.Unlock()
		return errors.New("会话仍在使用，MCP 切换未完成，请稍后重试")
	}
}

func (b *Board) ReleaseMCP(ctx context.Context, id string) error {
	c := b.current()
	if c == nil {
		return nil
	}
	return c.releaseMCP(ctx, id)
}

func (b *Board) mcpThread(ctx context.Context, c *client, method string, params object, selection any) (json.RawMessage, error) {
	cfg, key, err := b.mcpConfig(selection)
	if params["codePawApp"] == true {
		key += ":app"
	}
	if err != nil {
		return nil, err
	}
	if method == "thread/resume" {
		id, _ := params["threadId"].(string)
		c.mu.Lock()
		prev, known := c.mcpProfiles[id]
		pending := c.mcpClosing[id] != nil
		c.mu.Unlock()
		if known && (prev != key || pending) {
			if err = c.releaseMCP(ctx, id); err != nil {
				return nil, err
			}
		}
	}
	if cfg != nil {
		params["config"] = cfg
	}
	result, err := c.referenceRequest(ctx, method, params)
	if err != nil {
		return nil, err
	}
	var reply struct{ Thread struct{ ID string } }
	if json.Unmarshal(result, &reply) == nil && reply.Thread.ID != "" {
		c.mu.Lock()
		if c.mcpProfiles == nil {
			c.mcpProfiles = map[string]string{}
		}
		c.mcpProfiles[reply.Thread.ID] = key
		c.mu.Unlock()
	}
	return result, nil
}

// A probe never starts a model turn. Its temporary thread uses the same Codex
// authentication and transport as normal chats, with unrelated servers off.
func (b *Board) ProbeMCP(ctx context.Context, id, revision string) ([]string, error) {
	c := b.current()
	if c == nil {
		return nil, errors.New("请先连接 Codex")
	}
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	resources, err := s.mcpResources()
	if err != nil {
		return nil, err
	}
	r, ok := resources[id]
	if !ok || revision != r.Revision {
		return nil, errConflict
	}
	defs, err := codexMCP()
	if err != nil {
		return nil, err
	}
	cfg := object{}
	for name := range defs {
		if mcpKey.MatchString(name) && name != mcpName(r) {
			cfg["mcp_servers."+name+".enabled"] = false
		}
	}
	if err = configureMCP(cfg, r, defs, true, nil, true); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 35*time.Second)
	defer cancel()
	cwd, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	data, err := c.call(ctx, "thread/start", object{"cwd": cwd, "sandbox": "read-only", "approvalPolicy": "never", "ephemeral": true, "config": cfg})
	var reply struct{ Thread struct{ ID string } }
	if err != nil || json.Unmarshal(data, &reply) != nil || reply.Thread.ID == "" {
		return nil, errors.New("连接失败，请检查 MCP 命令、地址和授权配置")
	}
	tid := reply.Thread.ID
	defer func() {
		cleanup, stop := context.WithTimeout(context.Background(), 3*time.Second)
		defer stop()
		_, _ = c.call(cleanup, "thread/unsubscribe", object{"threadId": tid})
	}()
	query := object{"threadId": tid, "detail": "toolsAndAuthOnly", "serverName": mcpName(r)}
	for {
		response, e := c.call(ctx, "mcpServerStatus/list", query)
		var page struct {
			Data []struct {
				Name  string
				Tools map[string]json.RawMessage
			}
			NextCursor string
		}
		if e != nil || json.Unmarshal(response, &page) != nil {
			return nil, errors.New("无法读取 MCP 工具清单，请检查服务和登录状态")
		}
		for _, server := range page.Data {
			if server.Name == mcpName(r) {
				names := []string{}
				for tool := range server.Tools {
					names = append(names, tool)
				}
				slices.Sort(names)
				return names, nil
			}
		}
		if page.NextCursor == "" {
			return nil, fmt.Errorf("Codex 未发现服务 %s", r.Name)
		}
		query["cursor"] = page.NextCursor
	}
}
