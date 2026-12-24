package main

import (
	"cmp"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// Cloud projects never carry a path. Only local roots may be sent to Git,
// terminals, permissions, tasks or the Codex thread API.
type sidebarProject struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Path  string `json:"path,omitempty"`
	Cloud bool   `json:"cloud,omitempty"`
}

func (b *Board) Projects() ([]sidebarProject, error) {
	state, _, err := readProjectSettings(codexHome(), false)
	if err != nil {
		return nil, err
	}
	return state.catalog()
}

var cloudProjectID = regexp.MustCompile(`^g-p-[a-zA-Z0-9_-]+$`)

// Limit the sidebar to the active desktop owner AND the active workspace.
// An absent or unrecognised account must never reveal another account's cache.
func (s projectSettings) cloudProjects() []sidebarProject {
	var active struct{ AccountID string }
	var accounts map[string]struct {
		Projects, PinnedProjects []struct{ ID, Name string }
	}
	if s.read("electron:last-switched-workspace", &active) != nil || active.AccountID == "" ||
		s.read("chatgpt-sidebar-state-v2", &accounts) != nil {
		return nil
	}
	current := accounts[active.AccountID]
	var result []sidebarProject
	seen := map[string]bool{}
	for _, p := range slices.Concat(current.PinnedProjects, current.Projects) {
		if !cloudProjectID.MatchString(p.ID) || p.Name == "" || seen[p.ID] {
			continue
		}
		result = append(result, sidebarProject{ID: p.ID, Name: p.Name, Cloud: true})
		seen[p.ID] = true
	}
	return result
}

func (s projectSettings) catalog() ([]sidebarProject, error) {
	var local map[string]desktopProject
	var order, legacy, unified []string
	if err := s.read(localProjects, &local); err != nil {
		return nil, err
	}
	if s[localProjects] == nil {
		if err := s.read(workspaceRoots, &legacy); err != nil {
			return nil, err
		}
	}
	if err := s.read("project-order", &order); err != nil {
		return nil, err
	}
	// Older clients have only project-order. Never enumerate a Go map as UI order.
	ids := make([]string, 0, len(local))
	for id := range local {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	result := []sidebarProject{}
	seen := map[string]bool{}
	add := func(id, name, path string) {
		path = projectPath(path)
		key := strings.ToLower(path)
		if seen[key] || !filepath.IsAbs(path) {
			return
		}
		seen[key] = true
		result = append(result, sidebarProject{ID: id, Name: name, Path: path})
	}
	for _, id := range append(order, ids...) {
		p := local[id]
		for _, path := range p.RootPaths {
			add(id, p.Name, path)
		}
	}
	for _, path := range legacy {
		add("", "", path)
	}
	result = append(result, s.cloudProjects()...)
	if s.read("unified-sidebar-project-order-v1", &unified) == nil && len(unified) > 0 {
		ranks := make(map[string]int, len(unified))
		for i, k := range unified {
			ranks[k] = i
		}
		rank := func(p sidebarProject) int {
			prefix := "codex:project:"
			if p.Cloud {
				prefix = "chatgpt:project:"
			}
			if i, ok := ranks[prefix+p.ID]; ok {
				return i
			}
			return len(unified)
		}
		slices.SortStableFunc(result, func(a, b sidebarProject) int { return cmp.Compare(rank(a), rank(b)) })
	}
	return result, nil
}
