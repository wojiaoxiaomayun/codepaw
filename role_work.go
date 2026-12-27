package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

// Role IDs on work items are independent of thread_roles. Archived roles stay
// usable by existing work items, and historical records only carry snapshots.
func workRole(q queryOne, id string) (r role, err error) {
	var raw string
	if e := q.QueryRow(roleQuery+" WHERE r.id=?", id).Scan(&raw); e != nil {
		return r, errors.New("执行角色已失效，请重新选择")
	}
	if err = json.Unmarshal([]byte(raw), &r); err != nil {
		return
	}
	for _, p := range r.Description {
		if strings.TrimSpace(p.Text) != "" || p.GroupID != "" || p.ResourceID != "" {
			return r, nil
		}
	}
	return r, fmt.Errorf("请先填写角色描述 · %s", r.Name)
}
func roleRoots(refs []string, r role) []string {
	ids := slices.Clone(refs)
	for _, g := range r.Groups {
		ids = append(ids, g.Members...)
	}
	return ids
}
func checkTaskRole(q queryOne, t taskDefinition) error {
	if t.RoleID == "" {
		return nil
	}
	_, approval, err := taskInputs(q, t)
	if err != nil {
		return fmt.Errorf("%w · 执行角色或依赖不可用 · %v", errConfirmTask, err)
	}
	if approval != t.Approval {
		return fmt.Errorf("%w · 执行角色、资料或工具范围已变化", errConfirmTask)
	}
	return nil
}

type roleTaskPreview struct {
	Text   string      `json:"text"`
	Params []parameter `json:"params"`
}
type roleDependency struct {
	Name     string `json:"name"`
	Revision string `json:"revision"`
}
type runRole struct {
	ID           string                    `json:"id"`
	Name         string                    `json:"name"`
	Revision     string                    `json:"revision"`
	Avatar       string                    `json:"avatar"`
	Dependencies map[string]roleDependency `json:"dependencies"`
	Sources      []string                  `json:"sources,omitempty"`
}
type taskRolePlan struct {
	Request roleTurnRequest     `json:"req"`
	Text    string              `json:"text"`
	Tools   map[string][]string `json:"tools"`
}

func taskRoleSize(plan roleTurn, sending bool) int {
	n := len(plan.Text)
	if !sending {
		n += len(plan.Demand) * (len(rand.Text()) + 1)
	}
	return n
}

// A resource chosen in the task's own parameter is a direct attachment.
// Parameter edges inside a role group retain that group's delivery mode.
func taskRoleRefs(t taskDefinition, b bindings) []string {
	ids := slices.Clone(t.Refs)
	for _, p := range t.Params {
		if id := b.values[p.Name]; p.Kind == "resource" && id != "" && !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	return ids
}
func previewTaskRole(q queryOne, req roleTurnRequest, r role) (roleTurn, error) {
	t := taskDefinition{RoleID: r.ID, Refs: req.Refs, Params: req.Task.Params}
	if err := checkParameters(t.Params); err != nil {
		return roleTurn{}, err
	}
	loc, err := workspaceLocation(q)
	if err != nil {
		return roleTurn{}, err
	}
	b, err := bindParameters(q, t, req.Values, time.Now().In(loc), false)
	if err != nil {
		return roleTurn{}, err
	}
	req.Refs = taskRoleRefs(t, b)
	return renderRoleTurn(req, r, b, false)
}

func prepareTaskRole(q queryOne, t taskDefinition, out *claim, b bindings) (int, error) {
	r, err := workRole(q, t.RoleID)
	if err != nil {
		return 0, err
	}
	req := roleTurnRequest{ID: r.ID, Revision: r.Revision, TaskRun: out.Run.ID, Refs: taskRoleRefs(t, b)}
	plan, err := renderRoleTurn(req, r, b, false)
	if err != nil {
		return 0, err
	}
	record := &runRole{ID: r.ID, Name: r.Name, Revision: r.Revision, Avatar: r.Avatar, Dependencies: map[string]roleDependency{}, Sources: plan.Sources}
	for _, item := range b.entries {
		record.Dependencies[item.ID] = roleDependency{item.Name, item.Revision}
	}
	req.Stamp = plan.Stamp
	out.Role = &taskRolePlan{Request: req, Text: plan.Text, Tools: plan.Tools}
	out.Run.Role = record
	return taskRoleSize(plan, false), nil
}

// Resolve the claimed run's frozen values and authoritative configuration
// again at turn/start. Never trust a list of documents supplied by the client.
func dispatchTaskRole(tx *sql.Tx, req roleTurnRequest) (roleTurn, error) {
	run, err := getRun(tx, req.TaskRun)
	if err != nil || run.Status != "running" || run.Role == nil || run.Role.ID != req.ID || run.Role.Revision != req.Revision {
		return roleTurn{}, errConflict
	}
	t, err := getTask(tx, run.TaskID)
	if err != nil || t.RoleID != req.ID {
		return roleTurn{}, errConflict
	}
	if err = checkTaskRole(tx, t); err != nil {
		return roleTurn{}, err
	}
	r, err := loadRole(tx, req.ID, req.Revision)
	if err != nil {
		return roleTurn{}, err
	}
	loc, err := workspaceLocation(tx)
	if err != nil {
		return roleTurn{}, err
	}
	at := run.Created
	if run.Planned != 0 {
		at = run.Planned
	}
	b, err := bindParameters(tx, t, run.Values, time.UnixMilli(at).In(loc), true)
	if err != nil {
		return roleTurn{}, err
	}
	req.Task = nil
	req.Refs = taskRoleRefs(t, b)
	return renderRoleTurn(req, r, b, true)
}
