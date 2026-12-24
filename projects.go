package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
)

// The desktop keeps its own sidebar IDs, distinct from app-server project IDs.
// Never edit the app-server's thread database or touch the project directories.
const (
	localProjects    = "local-projects"
	workspaceRoots   = "electron-saved-workspace-roots"
	projectMapping   = "app-server-project-id-by-legacy-project-id-by-host"
	projectMigration = "electron-owner-value:app-server-projects-migration-by-host:"
)

type projectSettings map[string]json.RawMessage

type desktopProject struct {
	ID                     string
	Name                   string
	RootPaths              []string
	ChatGPTBacking         json.RawMessage
	ChatGPTBackingCreation json.RawMessage
}

func projectPath(p string) string {
	p = filepath.FromSlash(p)
	if len(p) >= 8 && strings.EqualFold(p[:8], `\\?\UNC\`) {
		p = `\\` + p[8:]
	} else {
		p = strings.TrimPrefix(p, `\\?\`)
	}
	return filepath.Clean(p)
}

func (s projectSettings) read(key string, dest any) error {
	if raw, ok := s[key]; ok && json.Unmarshal(raw, dest) != nil {
		return fmt.Errorf("无法识别 Codex 项目设置 %s，请在 Codex 中移除项目", key)
	}
	return nil
}

func readProjectSettings(home string, includeMemberships bool) (projectSettings, []byte, error) {
	state := projectSettings{}
	dbFile := filepath.Join(home, ".codex-global-state.sqlite")
	if _, err := os.Stat(dbFile); errors.Is(err, os.ErrNotExist) {
		// Older desktops used JSON. A leftover JSON file after migration is stale.
		data, err := os.ReadFile(filepath.Join(home, ".codex-global-state.json"))
		if errors.Is(err, os.ErrNotExist) {
			return state, []byte{}, nil
		}
		if err != nil {
			return nil, nil, err
		}
		err = json.Unmarshal(data, &state)
		return state, data, err
	}
	db, err := sql.Open("sqlite", sqliteDSN(dbFile)+"&mode=ro")
	if err != nil {
		return nil, nil, err
	}
	defer db.Close()
	// Read the selected account and its sidebar in the same SQLite snapshot.
	// Routine refreshes skip thread assignments and migration data.
	query := `WITH owner AS (SELECT json_extract(value,'$') AS id FROM settings
		WHERE scope='global' AND key='electron-renderer-content-owner' AND json_valid(value))
		SELECT key,value FROM settings WHERE (scope='global' AND
		(key IN ('local-projects','electron-saved-workspace-roots','project-order') OR
		 (? AND key IN ('app-server-project-id-by-legacy-project-id-by-host',
		 'project-appearances','thread-project-assignments','projectless-thread-ids',
		 'electron-owner-value:app-server-projects-migration-by-host:' || (SELECT id FROM owner)))))
		OR (key IN ('unified-sidebar-project-order-v1','chatgpt-sidebar-state-v2','electron:last-switched-workspace')
		 AND scope='electron-owner-atoms:' || (SELECT id FROM owner))`
	rows, err := db.Query(query, includeMemberships)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var key string
		var value []byte
		if err := rows.Scan(&key, &value); err != nil {
			return nil, nil, err
		}
		state[key] = value
	}
	return state, nil, rows.Err()
}

var projectChanged = errors.New("Codex 项目记录已变化，请刷新后重试")
var ambiguousProject = errors.New("该目录关联多个项目或多个根目录，请在 Codex 中管理，避免误删")

// Keep unrelated objects as raw JSON so new desktop fields survive edits.
func (s projectSettings) without(path string) (projectSettings, string, error) {
	updates := projectSettings{}
	set := func(k string, v any) { updates[k], _ = json.Marshal(v) }
	match := func(p string) bool { return strings.EqualFold(projectPath(p), path) }
	var roots []string
	if err := s.read(workspaceRoots, &roots); err != nil {
		return nil, "", err
	}
	if slices.ContainsFunc(roots, match) {
		set(workspaceRoots, slices.DeleteFunc(roots, match))
	}

	var projects projectSettings
	if err := s.read(localProjects, &projects); err != nil {
		return nil, "", err
	}
	id := ""
	for key := range projects {
		var p desktopProject
		if err := projects.read(key, &p); err != nil {
			return nil, "", err
		}
		if !slices.ContainsFunc(p.RootPaths, match) {
			continue
		}
		if len(p.RootPaths) != 1 || id != "" {
			return nil, "", ambiguousProject
		}
		if key == "" || (p.ID != "" && p.ID != key) {
			return nil, "", projectChanged
		}
		for _, link := range []json.RawMessage{p.ChatGPTBacking, p.ChatGPTBackingCreation} {
			if len(link) > 0 && string(link) != "null" {
				return nil, "", errors.New("该目录关联 ChatGPT 项目，请在 Codex 中移除")
			}
		}
		id = key
	}
	if id == "" {
		return updates, "", nil
	}
	delete(projects, id)
	set(localProjects, projects)
	var order, unassigned []string
	var appearances, assignments projectSettings
	for key, dest := range map[string]any{"project-order": &order, "project-appearances": &appearances,
		"thread-project-assignments": &assignments, "projectless-thread-ids": &unassigned} {
		if err := s.read(key, dest); err != nil {
			return nil, "", err
		}
	}
	if slices.Contains(order, id) {
		set("project-order", slices.DeleteFunc(order, func(v string) bool { return v == id }))
	}
	if _, ok := appearances[id]; ok {
		delete(appearances, id)
		set("project-appearances", appearances)
	}
	n := len(assignments)
	for thread := range assignments {
		var a struct{ ProjectKind, ProjectID string }
		if err := assignments.read(thread, &a); err != nil {
			return nil, "", err
		}
		if a.ProjectKind == "local" && a.ProjectID == id {
			delete(assignments, thread)
			if !slices.Contains(unassigned, thread) {
				unassigned = append(unassigned, thread)
			}
		}
	}
	if len(assignments) != n {
		set("thread-project-assignments", assignments)
		set("projectless-thread-ids", unassigned)
	}
	return updates, id, nil
}

// Recheck before replacing any setting. A running desktop may have changed it
// while the app-server was starting up. A failed sync can safely be retried.
func (s projectSettings) save(home string, raw []byte, updates projectSettings) error {
	if len(updates) == 0 {
		return nil
	}
	if raw != nil {
		file := filepath.Join(home, ".codex-global-state.json")
		if len(raw) == 0 {
			if err := os.MkdirAll(home, 0700); err != nil {
				return err
			}
		}
		maps.Copy(s, updates)
		data, err := json.Marshal(s)
		if err != nil {
			return err
		}
		tmp, err := os.CreateTemp(home, ".codepaw-projects-*")
		if err != nil {
			return err
		}
		defer os.Remove(tmp.Name())
		_, err = tmp.Write(data)
		closeErr := tmp.Close()
		if err != nil {
			return err
		}
		if closeErr != nil {
			return closeErr
		}
		if len(raw) == 0 {
			// A first-time install must not overwrite a newly created desktop file.
			return os.Link(tmp.Name(), file)
		}
		if now, err := os.ReadFile(file); err != nil || !bytes.Equal(now, raw) {
			return projectChanged
		}
		return os.Rename(tmp.Name(), file)
	}
	db, err := sql.Open("sqlite", sqliteDSN(filepath.Join(home, ".codex-global-state.sqlite"))+"&mode=rw")
	if err != nil {
		return err
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for key, value := range updates {
		var old []byte
		err := tx.QueryRow("SELECT value FROM settings WHERE scope='global' AND key=?", key).Scan(&old)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if !bytes.Equal(old, s[key]) {
			return projectChanged
		}
		if _, err = tx.Exec(`INSERT INTO settings(scope,key,value) VALUES('global',?,?)
			ON CONFLICT(scope,key) DO UPDATE SET value=excluded.value`, key, string(value)); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (b *Board) RemoveProject(ctx context.Context, path string) (bool, error) {
	b.projectWrite.Lock()
	defer b.projectWrite.Unlock()
	path = projectPath(path)
	if !filepath.IsAbs(path) {
		return false, errors.New("请选择完整的项目路径")
	}
	home := codexHome()
	s, raw, err := readProjectSettings(home, true)
	if err != nil {
		return false, fmt.Errorf("读取 Codex 项目失败：%w", err)
	}
	updates, id, err := s.without(path)
	if err != nil {
		return false, err
	}
	// The desktop may already have removed it since the menu opened.
	if len(updates) == 0 {
		return false, nil
	}
	_, mapping, err := s.serverMapping(home)
	if err != nil {
		return false, err
	}
	// Pre-migration desktops only have a local record. Keep existing ID mappings
	// after removal so a stale desktop cache cannot import the project again.
	if mapping != nil && id != "" {
		err = b.withProjectServer(ctx, func(ctx context.Context, call projectCall) error {
			return deleteServerProject(ctx, call, path, mapping[id])
		})
		if err != nil {
			return false, fmt.Errorf("同步 Codex 项目失败：%w", err)
		}
	}
	if err = s.save(home, raw, updates); err != nil {
		return false, fmt.Errorf("更新 Codex 项目列表失败，请重试：%w", err)
	}
	return true, nil
}

type projectCall func(context.Context, string, any) (json.RawMessage, error)

func (b *Board) withProjectServer(ctx context.Context, action func(context.Context, projectCall) error) error {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	b.mu.Lock()
	proxy := b.proxy
	b.mu.Unlock()
	cmd, err := codexCommand(ctx, proxy)
	if err != nil {
		return err
	}
	// Only this short-lived connection opts into the experimental project API.
	c, err := launchServer(cmd, nil, func(string) {}, true)
	if err != nil {
		return err
	}
	defer c.stop()
	return action(ctx, c.call)
}

func findServerProject(ctx context.Context, call projectCall, path, expected string) (string, error) {
	params := object{"limit": 100}
	var id string
	for {
		data, err := call(ctx, "project/list", params)
		if err != nil {
			return "", err
		}
		var page struct {
			Data []struct {
				ID    string
				Roots []struct{ Path string }
			}
			NextCursor string
		}
		if json.Unmarshal(data, &page) != nil || page.Data == nil {
			return "", projectChanged
		}
		for _, p := range page.Data {
			matches := slices.ContainsFunc(p.Roots, func(root struct{ Path string }) bool {
				return strings.EqualFold(projectPath(root.Path), path)
			})
			if !matches && p.ID != expected {
				continue
			}
			if !matches || p.ID == "" || (expected != "" && p.ID != expected) {
				return "", projectChanged
			}
			if len(p.Roots) != 1 || id != "" {
				return "", ambiguousProject
			}
			id = p.ID
		}
		if page.NextCursor == "" {
			return id, nil
		}
		if params["cursor"] == page.NextCursor {
			return "", projectChanged
		}
		params["cursor"] = page.NextCursor
	}
}

func deleteServerProject(ctx context.Context, call projectCall, path, expected string) error {
	id, err := findServerProject(ctx, call, path, expected)
	if err != nil || id == "" {
		return err
	}
	_, err = call(ctx, "project/delete", object{"projectId": id})
	return err
}

func (s projectSettings) serverMapping(home string) (map[string]map[string]string, map[string]string, error) {
	var hosts map[string]map[string]string
	if err := s.read(projectMapping, &hosts); err != nil {
		return nil, nil, err
	}
	for host, ids := range hosts {
		if local, ok := strings.CutPrefix(host, "local:"); ok && strings.EqualFold(projectPath(local), projectPath(home)) {
			return hosts, ids, nil
		}
	}
	// A freshly migrated account with zero projects has no ID mapping yet.
	for key := range s {
		if !strings.HasPrefix(key, projectMigration) {
			continue
		}
		var migration map[string]struct{ ProjectsMigrated bool }
		if err := s.read(key, &migration); err != nil {
			return nil, nil, err
		}
		for host, status := range migration {
			local, ok := strings.CutPrefix(host, "local:")
			if ok && status.ProjectsMigrated && strings.EqualFold(projectPath(local), projectPath(home)) {
				if hosts == nil {
					hosts = make(map[string]map[string]string)
				}
				hosts[host] = map[string]string{}
				return hosts, hosts[host], nil
			}
		}
	}
	return hosts, nil, nil
}

func (b *Board) AddProject(ctx context.Context, path string) error {
	path, err := projectDirectory(projectPath(path))
	if err != nil {
		return err
	}
	if dir, err := dataFolder("workspace"); err == nil {
		root := filepath.Join(dir, "TemporarySessions")
		if rel, err := filepath.Rel(root, path); err == nil && filepath.IsLocal(rel) {
			return errors.New("临时会话目录不能加入项目列表")
		}
	}
	b.projectWrite.Lock()
	defer b.projectWrite.Unlock()
	home := codexHome()
	s, raw, err := readProjectSettings(home, true)
	if err != nil {
		return err
	}
	current, err := s.catalog()
	if err != nil {
		return err
	}
	for _, existing := range current {
		if strings.EqualFold(existing.Path, path) {
			return nil
		}
	}
	// Only the explicit folder picker reaches here. Legacy desktops without
	// project objects keep their original ordered workspace list.
	updates := projectSettings{}
	hosts, mapping, err := s.serverMapping(home)
	if err != nil {
		return err
	}
	if _, legacy := s[workspaceRoots]; legacy && s[localProjects] == nil && mapping == nil {
		var roots []string
		if err := s.read(workspaceRoots, &roots); err != nil {
			return err
		}
		updates[workspaceRoots], _ = json.Marshal(append(roots, path))
		return s.save(home, raw, updates)
	}

	var order []string
	projects := projectSettings{}
	if err = s.read(localProjects, &projects); err != nil {
		return err
	}
	if projects == nil {
		return projectChanged
	}
	if err = s.read("project-order", &order); err != nil {
		return err
	}
	id := uuid.NewString()
	name := filepath.Base(path)
	if name == string(filepath.Separator) || name == "." {
		name = path
	}
	now := time.Now().UnixMilli()
	projects[id], _ = json.Marshal(object{"id": id, "name": name, "rootPaths": []string{path}, "createdAt": now, "updatedAt": now})
	updates[localProjects], _ = json.Marshal(projects)
	updates["project-order"], _ = json.Marshal(append(order, id))

	if mapping != nil {
		err = b.withProjectServer(ctx, func(ctx context.Context, call projectCall) error {
			// Reuse an unregistered result from an interrupted previous write.
			serverID, err := findServerProject(ctx, call, path, "")
			if err != nil {
				return err
			}
			if serverID == "" {
				data, err := call(ctx, "project/create", object{"idempotencyKey": id, "name": name, "roots": []object{{"path": path}}})
				if err != nil {
					return err
				}
				var created struct{ Project struct{ ID string } }
				if json.Unmarshal(data, &created) != nil || created.Project.ID == "" {
					return projectChanged
				}
				serverID = created.Project.ID
			} else {
				for _, v := range mapping {
					if v == serverID {
						return projectChanged
					}
				}
			}
			mapping[id] = serverID
			return nil
		})
		if err != nil {
			return fmt.Errorf("同步 Codex 项目失败：%w", err)
		}
		updates[projectMapping], _ = json.Marshal(hosts)
	}
	return s.save(home, raw, updates)
}
