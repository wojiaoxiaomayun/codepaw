package main

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

type taskRunConfig struct {
	Model  string `json:"model"`
	Effort string `json:"effort"`
	Access string `json:"access"`
}

func (t taskDefinition) runConfig() *taskRunConfig {
	return &taskRunConfig{Model: t.Model, Effort: t.Effort, Access: t.Access}
}

// Keep thread negotiation separate from the options sent to turn/start.
// In particular a resumed thread can report a different model.
type taskRuntime struct {
	Stage           string         `json:"stage"`
	ThreadSource    string         `json:"threadSource,omitempty"`
	ThreadModel     string         `json:"threadModel,omitempty"`
	ThreadEffort    string         `json:"threadEffort,omitempty"`
	EffectiveAccess string         `json:"effectiveAccess,omitempty"`
	SandboxPolicy   string         `json:"sandboxPolicy,omitempty"`
	ApprovalPolicy  string         `json:"approvalPolicy,omitempty"`
	Turn            *taskRunConfig `json:"turn,omitempty"`
}

type windowsSandboxStatus struct {
	ObservedAt int64  `json:"observedAt"`
	Mode       string `json:"mode"`
	Readiness  string `json:"readiness"`
	Enabled    *bool  `json:"enabled"`
}

// Project only documented status values. Neither the rest of config/read
// (which can include credentials) nor arbitrary RPC errors leave this function.
func readSandboxStatus(ctx context.Context, cwd string, call func(context.Context, string, any) (json.RawMessage, error)) windowsSandboxStatus {
	status := windowsSandboxStatus{ObservedAt: time.Now().UnixMilli(), Mode: "unknown", Readiness: "unknown"}
	ctx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()
	var config struct {
		Config struct{ Windows struct{ Sandbox string } }
	}
	var readiness struct{ Status string }
	raw, err := call(ctx, "config/read", object{"cwd": cwd, "includeLayers": false, "excludeOrigins": true})
	if err == nil && json.Unmarshal(raw, &config) == nil {
		switch mode := config.Config.Windows.Sandbox; mode {
		case "elevated", "unelevated", "mxc", "disabled":
			status.Mode = mode
		}
	}
	raw, err = call(ctx, "windowsSandbox/readiness", nil)
	if err == nil && json.Unmarshal(raw, &readiness) == nil {
		switch readiness.Status {
		case "ready", "notConfigured", "updateRequired":
			status.Readiness = readiness.Status
		}
	}
	switch {
	case status.Mode == "disabled" || (status.Mode == "unknown" && status.Readiness == "notConfigured"):
		v := false
		status.Enabled = &v
	case status.Readiness == "ready":
		v := true
		status.Enabled = &v
	}
	return status
}

func (b *Board) taskSandbox(ctx context.Context, cwd string) *windowsSandboxStatus {
	if c := b.current(); c != nil {
		status := readSandboxStatus(ctx, cwd, c.call)
		return &status
	}
	return nil
}

func (b *Board) TaskSandboxStatus(ctx context.Context, taskID string) (*windowsSandboxStatus, error) {
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	t, err := getTask(s.db, taskID)
	if err != nil {
		return nil, err
	}
	return b.taskSandbox(ctx, t.Workspace), nil
}

// Old runs predate structured diagnostics. Read just the three fields from
// the immutable snapshot on demand, never the current task or the prompt.
func (b *Board) TaskRunConfigs(taskID string, runIDs []string) (map[string]taskRunConfig, error) {
	if len(runIDs) > 50 {
		return nil, errors.New("每次最多读取 50 条执行配置")
	}
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	ids, err := json.Marshal(runIDs)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(`SELECT id, snapshot->>'$.task.model', snapshot->>'$.task.effort', snapshot->>'$.task.access'
		FROM task_runs WHERE task=? AND id IN (SELECT value FROM json_each(?)) AND json_valid(snapshot)
		AND json_type(snapshot,'$.task.model')='text' AND json_type(snapshot,'$.task.effort')='text'
		AND json_type(snapshot,'$.task.access')='text'`, taskID, string(ids))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	configs := make(map[string]taskRunConfig)
	for rows.Next() {
		var id string
		var config taskRunConfig
		if err = rows.Scan(&id, &config.Model, &config.Effort, &config.Access); err != nil {
			return nil, err
		}
		configs[id] = config
	}
	return configs, rows.Err()
}
