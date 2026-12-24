package main

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"sync"
)

// Only a running task can obtain this grant. The client supplies a run ID,
// never its own list of authorized paths. Each grant lives for one turn.
type taskHistory struct {
	paths    []string
	excluded map[string]bool
	mu       sync.Mutex
	listed   map[string]bool
}

func (b *Board) taskHistoryFor(runID string) (*taskHistory, error) {
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	r, err := getRun(s.db, runID)
	if err != nil || r.Status != "running" {
		return nil, errors.New("任务未在执行，无法读取会话")
	}
	t, err := getTask(s.db, r.TaskID)
	if err != nil || !(t.History == "all" || t.History == "projects" && len(t.Paths) > 0 || oldHistoryWindow.MatchString(t.History)) {
		return nil, errors.New("任务未授权会话记录")
	}
	h := &taskHistory{paths: t.Paths, excluded: map[string]bool{t.Target: true}, listed: map[string]bool{}}
	rows, err := s.db.Query("SELECT DISTINCT body->>'threadId' FROM task_runs WHERE task=? AND body->>'threadId'<>''", t.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		h.excluded[id] = true
	}
	return h, rows.Err()
}

func (h *taskHistory) permits(id, cwd string) bool {
	if !referenceID.MatchString(id) || h.excluded[id] || cwd == "" {
		return false
	}
	for _, path := range h.paths {
		if strings.EqualFold(filepath.Clean(path), filepath.Clean(cwd)) {
			return true
		}
	}
	return len(h.paths) == 0
}

type taskThread struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Cwd       string `json:"cwd"`
	UpdatedAt int64  `json:"updatedAt"`
}

func (h *taskHistory) page(raw []byte) (string, error) {
	var data struct {
		Data       []taskThread
		NextCursor string
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		return "", err
	}
	items := []taskThread{}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, th := range data.Data {
		if h.permits(th.ID, th.Cwd) {
			h.listed[th.ID] = true
			items = append(items, th)
		}
	}
	out, err := json.Marshal(object{"threads": items, "nextCursor": data.NextCursor})
	return string(out), err
}

func (c *client) readTaskHistory(ctx context.Context, h *taskHistory, a referenceArgs) (string, error) {
	if a.ThreadID == "task_history" {
		params := object{"limit": 40, "sortKey": "updated_at", "useStateDbOnly": true, "modelProviders": []string{}, "sourceKinds": []string{"cli", "vscode", "appServer"}}
		if a.Cursor != "" {
			params["cursor"] = a.Cursor
		}
		if len(h.paths) > 0 {
			params["cwd"] = h.paths
		}
		if a.Query != "" {
			params["searchTerm"] = a.Query
		}
		result, err := c.call(ctx, "thread/list", params)
		if err != nil {
			return "", errors.New("无法查询授权的会话列表")
		}
		return h.page(result)
	}
	h.mu.Lock()
	listed := h.listed[a.ThreadID]
	h.mu.Unlock()
	if !listed {
		return "", errors.New("请先从 task_history 查询已授权的会话 ID")
	}
	// Recheck membership in case the conversation moved after listing.
	result, err := c.call(ctx, "thread/read", object{"threadId": a.ThreadID, "includeTurns": false})
	var detail struct{ Thread taskThread }
	if err != nil || json.Unmarshal(result, &detail) != nil || detail.Thread.ID != a.ThreadID || !h.permits(a.ThreadID, detail.Thread.Cwd) {
		return "", errors.New("会话已不可用或不在本次授权范围内")
	}
	return c.readReference(ctx, a)
}
