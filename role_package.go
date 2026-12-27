package main

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
)

// Package names are derived from labels, never interpreted as paths. Allocate
// every direct path before walking references, so a later direct member keeps
// its own group even when it was already referenced by an earlier document.
type packageNames map[string]bool

var slugSeparator = regexp.MustCompile(`[^\p{Ll}\p{Lo}\p{Nd}]+`)

func (used packageNames) allocate(label, id string) string {
	slug := strings.Trim(slugSeparator.ReplaceAllString(strings.ToLower(label), "-"), "-")
	if len([]rune(slug)) > 40 {
		slug = strings.TrimRight(string([]rune(slug)[:40]), "-")
	}
	if slug == "" || !filepath.IsLocal(slug) {
		slug = "item"
	}
	name := slug
	for i := 0; used[name]; i++ {
		name = fmt.Sprintf("%s-%.4x", slug, sha256.Sum256([]byte(fmt.Sprint(id, "/", i))))
	}
	used[name] = true
	return name
}

type rolePackage struct {
	bindings
	items    map[string]resource
	paths    map[string]string
	groups   map[string]string
	tools    map[string][]string
	services []string
	notes    []string
}

func (p *rolePackage) dependencies(r resource) []string {
	ids := slices.Clone(r.Refs)
	for _, param := range r.Params {
		if id := p.values[param.Name]; param.Kind == "resource" && id != "" && !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	return ids
}

func planRolePackage(r role, b bindings) (*rolePackage, error) {
	p := &rolePackage{bindings: b, items: map[string]resource{}, paths: map[string]string{}, groups: map[string]string{}, tools: map[string][]string{}}
	for _, item := range b.entries {
		p.items[item.ID] = item
	}
	dirs := packageNames{"skills": true, "related": true}
	skills, related := packageNames{}, packageNames{}
	allocate := func(id, dir string, names packageNames) {
		item := p.items[id]
		if item.MCP != nil {
			return
		}
		if item.Skill != nil {
			p.paths[id] = "references/skills/" + skills.allocate(item.Name, id) + "/SKILL.md"
		} else {
			p.paths[id] = "references/" + dir + "/" + names.allocate(item.Name, id) + ".md"
		}
	}
	for _, g := range r.Groups {
		p.groups[g.ID] = g.Name
		names := packageNames{}
		dir := dirs.allocate(g.Name, g.ID)
		for _, id := range g.Members {
			allocate(id, dir, names)
		}
	}
	for _, item := range b.entries {
		if _, exists := p.paths[item.ID]; !exists {
			allocate(item.ID, "related", related)
		}
	}

	// Keep each incoming edge to a service. A restricted skill dependency must
	// not become an unrestricted direct reference just because it was deduped.
	visited := map[string]bool{}
	var visit func(string, resource, string) error
	visit = func(id string, parent resource, chain string) error {
		item := p.items[id]
		chain += " → " + item.Name
		if item.MCP != nil {
			tools, err := item.MCP.selection(parent.MCPTools[id])
			if err != nil {
				return fmt.Errorf("%s · %w", chain, err)
			}
			prior, exists := p.tools[id]
			if !exists {
				p.services = append(p.services, id)
				p.tools[id] = slices.Clone(tools)
			} else if len(tools) == 0 {
				p.tools[id] = nil
			} else if len(prior) > 0 {
				for _, name := range tools {
					if !slices.Contains(p.tools[id], name) {
						p.tools[id] = append(p.tools[id], name)
					}
				}
			}
			scope := "服务默认范围"
			if len(tools) > 0 {
				scope = strings.Join(tools, "、")
			}
			p.notes = append(p.notes, chain+" · "+scope)
			return nil
		}
		if visited[id] {
			return nil
		}
		visited[id] = true
		for _, dep := range p.dependencies(item) {
			if err := visit(dep, item, chain); err != nil {
				return err
			}
		}
		return nil
	}
	for _, g := range r.Groups {
		for _, id := range g.Members {
			if err := visit(id, resource{}, r.Name+" → "+g.Name); err != nil {
				return nil, err
			}
		}
	}
	return p, nil
}

var mdLabel = strings.NewReplacer(`\`, `\\`, "[", `\[`, "]", `\]`, "\n", " ", "\r", " ")

func (p *rolePackage) link(from, id string) string {
	name := mdLabel.Replace(p.items[id].Name)
	if p.items[id].MCP != nil {
		return name + "（外部 MCP）"
	}
	rel, _ := filepath.Rel(filepath.Dir(from), p.paths[id])
	return "[" + name + "](" + filepath.ToSlash(rel) + ")"
}

// Plain documents and role text share CodePaw's parameter defaults. Resolve
// them once, turning unfilled parameters into portable questions.
func (p *rolePackage) resolve(text string) (string, error) {
	for _, match := range paramToken.FindAllStringSubmatch(text, -1) {
		key := strings.TrimSpace(match[1])
		if v, ok := p.labels[key]; !ok || v == "" {
			p.labels[key] = "（使用前向用户询问「" + key + "」）"
			p.values[key] = ""
		} else if p.values[key] != "" {
			note := "已固定 " + key + " · " + v
			if !slices.Contains(p.notes, note) {
				p.notes = append(p.notes, note)
			}
		}
	}
	return p.render(text)
}

func (p *rolePackage) entry(r role) (string, error) {
	var desc strings.Builder
	for _, part := range r.Description {
		switch {
		case part.GroupID != "":
			desc.WriteString(mdLabel.Replace(p.groups[part.GroupID]))
		case part.ResourceID != "":
			desc.WriteString(p.link("SKILL.md", part.ResourceID))
		default:
			t, err := p.resolve(part.Text)
			if err != nil {
				return "", err
			}
			desc.WriteString(t)
		}
	}
	if strings.TrimSpace(desc.String()) == "" {
		return "", errors.New("请先填写角色描述")
	}
	var out strings.Builder
	fmt.Fprintf(&out, "# %s\n\n%s\n", mdLabel.Replace(r.Name), desc.String())
	for _, g := range r.Groups {
		if len(g.Members) == 0 {
			continue
		}
		fmt.Fprintf(&out, "\n## %s\n\n", mdLabel.Replace(g.Name))
		if g.Mode == "always" {
			out.WriteString("开始工作前请阅读本组资料和技能指令，包括其中的关联资料。\n\n")
		} else {
			out.WriteString("按任务需要阅读以下资料和技能指令。\n\n")
		}
		for _, id := range g.Members {
			item := p.items[id]
			fmt.Fprint(&out, "- ", p.link("SKILL.md", id))
			if item.Skill != nil {
				fmt.Fprint(&out, " · ", item.Skill.Description, "（相对路径以该技能目录为准）")
			} else if item.MCP == nil && item.Tags != "" {
				fmt.Fprint(&out, " · ", mdLabel.Replace(item.Tags))
			}
			out.WriteString("\n")
		}
	}
	if len(p.services) > 0 {
		out.WriteString("\n## 外部 MCP 依赖\n\n需要单独配置以下服务。服务不可用时告知用户，并询问替代方式。\n\n")
		for _, id := range p.services {
			scope := strings.Join(p.tools[id], "、")
			if scope == "" {
				scope = "服务默认范围"
			}
			fmt.Fprintf(&out, "- %s · %s\n", mdLabel.Replace(p.items[id].Name), scope)
		}
	}
	return out.String(), nil
}

func (p *rolePackage) writeDocument(dir string, item resource) error {
	var lines []string
	if item.Environment != "" {
		lines = append(lines, "环境 · "+item.Environment)
	}
	for _, f := range item.Fields {
		lines = append(lines, f.Name+" = "+f.Value)
	}
	lines = append(lines, item.Text)
	text, err := p.resolve(strings.Join(lines, "\n"))
	if err != nil {
		return err
	}
	rel := p.paths[item.ID]
	var out strings.Builder
	fmt.Fprintf(&out, "# %s\n\n%s\n", mdLabel.Replace(item.Name), text)
	if deps := p.dependencies(item); len(deps) > 0 {
		out.WriteString("\n## 关联资料\n\n")
		for _, dep := range deps {
			fmt.Fprintln(&out, "- "+p.link(rel, dep))
		}
	}
	target := filepath.Join(dir, filepath.FromSlash(rel))
	if err = os.MkdirAll(filepath.Dir(target), 0700); err != nil {
		return err
	}
	return os.WriteFile(target, []byte(out.String()), 0600)
}

func (p *rolePackage) build(s *workspaceStore, r role, dir, name, summary string) (resource, error) {
	var result resource
	if !skillName.MatchString(name) || utf8.RuneCountInString(name) > 64 || !filepath.IsLocal(name) {
		return result, errors.New("技能名称可用中文、小写字母和数字，词间可用单个连字符，最多 64 个字符")
	}
	if strings.TrimSpace(summary) == "" {
		return result, errors.New("请填写技能用途简介")
	}
	text, err := p.entry(r)
	if err != nil {
		return result, err
	}
	result = resource{ID: uuid.NewString(), Name: name, Kind: "Skill", Text: text, Skill: &skillInfo{Description: summary}, Refs: p.services, MCPTools: p.tools}
	data, err := (skillDocument{}).render(result)
	if err != nil {
		return result, err
	}
	if err = os.WriteFile(filepath.Join(dir, "SKILL.md"), data, 0600); err != nil {
		return result, err
	}
	for _, item := range p.entries {
		if item.MCP != nil {
			continue
		}
		if item.Skill != nil {
			src, e := s.skillDirectory(item.ID)
			if e != nil || src != item.Skill.Dir {
				return result, errors.New("技能目录无效 · " + item.Name)
			}
			dest := filepath.Dir(filepath.Join(dir, filepath.FromSlash(p.paths[item.ID])))
			// Preserve the whole subpackage, including the original entry name, to
			// keep script paths and references back to SKILL.md intact.
			info, _, e := inspectSkill(src, dest)
			if e != nil {
				return result, fmt.Errorf("%s · %w", item.Name, e)
			}
			if info.Hash != item.Skill.Hash {
				return result, fmt.Errorf("%s · %w", item.Name, errSkillChanged)
			}
		} else if err = p.writeDocument(dir, item); err != nil {
			return result, fmt.Errorf("%s · %w", item.Name, err)
		}
	}
	info, _, err := inspectSkill(dir, "")
	if err != nil {
		return result, err
	}
	result.Skill = &info
	return result, nil
}
