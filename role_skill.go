package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

type roleSkillPreview struct {
	Token  string      `json:"token"`
	Files  []string    `json:"files"`
	Notes  []string    `json:"notes"`
	Count  int         `json:"count"`
	Fields []parameter `json:"fields,omitempty"`
}

type stagedRoleSkill struct {
	mu           sync.Mutex
	timer        *time.Timer
	id, revision string
	versions     map[string]string
	hashes       map[string]string
	skill        resource
}

var errRolePreview = errors.New("预览已失效，请重新预览")
var errRoleChanged = errors.New("角色或资料已更新，请重新预览")
var roleFileLink = regexp.MustCompile(`\]\(<?([^\s)>]+)`)

// Inspect the staged files, never follow a Markdown link to read or collect
// further files. Report local references that won't travel with the package.
func checkRoleFiles(info skillInfo) ([]string, error) {
	names := append([]string{"SKILL.md"}, info.Files...)
	seen := map[string]bool{}
	for _, name := range names {
		key := strings.ToLower(name)
		if seen[key] {
			return nil, fmt.Errorf("文件名大小写冲突 · %s", name)
		}
		seen[key] = true
	}
	var notes []string
	root, err := os.OpenRoot(info.Dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	for _, name := range names {
		data, err := root.ReadFile(name)
		if err != nil {
			return nil, err
		}
		if !utf8.Valid(data) || slices.Contains(data, byte(0)) {
			continue
		}
		if roleSecret.Match(data) {
			return nil, fmt.Errorf("文件含疑似凭据，请移除后重试 · %s", name)
		}
		if !strings.HasSuffix(strings.ToLower(name), ".md") {
			continue
		}
		for _, m := range roleFileLink.FindAllSubmatch(data, -1) {
			raw := string(m[1])
			u, e := url.Parse(raw)
			if e == nil && (u.Scheme == "https" || u.Scheme == "http" || u.Scheme == "mailto" || u.Path == "") {
				continue
			}
			if e != nil || u.IsAbs() || path.IsAbs(u.Path) || !slices.Contains(names, path.Join(path.Dir(name), u.Path)) {
				notes = append(notes, fmt.Sprintf("%s · 外部或缺失的文件链接 %s", name, raw))
			}
		}
	}
	return notes, nil
}

func (b *Board) PrepareRoleSkill(id, revision, name, summary string, values paramValues) (roleSkillPreview, error) {
	var out roleSkillPreview
	s, err := b.library()
	if err != nil {
		return out, err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	r, err := loadRole(tx, id, revision)
	if err != nil {
		return out, err
	}
	inputs, err := r.inputs(tx, values)
	if err != nil {
		return out, err
	}
	// Release the workspace while copying and inspecting the isolated package.
	if err = tx.Rollback(); err != nil {
		return out, err
	}
	plan, err := planRolePackage(r, inputs)
	if err != nil {
		return out, err
	}
	dir, err := os.MkdirTemp("", "codepaw-role-")
	if err != nil {
		return out, err
	}
	defer func() {
		if out.Token == "" {
			_ = os.RemoveAll(dir)
		}
	}()
	item, err := plan.build(s, r, dir, name, summary)
	if err != nil {
		return out, err
	}
	notes, err := checkRoleFiles(*item.Skill)
	if err != nil {
		return out, err
	}
	stage := &stagedRoleSkill{id: id, revision: revision, skill: item, versions: map[string]string{}, hashes: map[string]string{}}
	for _, dep := range plan.entries {
		stage.versions[dep.ID] = dep.Revision
		if dep.Skill != nil {
			stage.hashes[dep.ID] = dep.Skill.Hash
		}
	}
	token := uuid.NewString()
	out = roleSkillPreview{Token: token, Files: append([]string{"SKILL.md"}, item.Skill.Files...), Notes: append(plan.notes, notes...), Count: len(plan.entries)}
	out.Fields = inputs.fields()
	stage.timer = time.AfterFunc(time.Hour, func() { b.ReleaseRoleSkill(token) })
	b.rolePreviews.Store(token, stage)
	return out, nil
}

func (inputs bindings) fields() []parameter {
	fields := []parameter{}
	definitions := map[string]parameter{}
	for _, dep := range inputs.entries {
		for _, field := range dep.Params {
			if prior, exists := definitions[field.Name]; !exists || field.Required && !prior.Required {
				definitions[field.Name] = field
			}
		}
	}
	for key, value := range inputs.values {
		field, ok := definitions[key]
		if !ok {
			field = parameter{Name: key, Kind: "text"}
		}
		field.Value = value
		fields = append(fields, field)
	}
	sort.Slice(fields, func(i, j int) bool { return fields[i].Name < fields[j].Name })
	return fields
}

func (b *Board) ReleaseRoleSkill(token string) {
	if v, ok := b.rolePreviews.LoadAndDelete(token); ok {
		p := v.(*stagedRoleSkill)
		p.mu.Lock()
		defer p.mu.Unlock()
		p.timer.Stop()
		_ = os.RemoveAll(p.skill.Skill.Dir)
	}
}

func (b *Board) RoleSkillFile(token, name string) (string, error) {
	v, ok := b.rolePreviews.Load(token)
	if !ok {
		return "", errRolePreview
	}
	p := v.(*stagedRoleSkill)
	p.mu.Lock()
	defer p.mu.Unlock()
	info := p.skill.Skill
	if name != "SKILL.md" && !slices.Contains(info.Files, name) {
		return "", errors.New("附属文件不存在")
	}
	root, err := os.OpenRoot(info.Dir)
	if err != nil {
		return "", err
	}
	defer root.Close()
	return limitedText(root, name, 2<<20)
}

func (p *stagedRoleSkill) check(tx *sql.Tx) error {
	if _, err := loadRole(tx, p.id, p.revision); err != nil {
		return errRoleChanged
	}
	for id, revision := range p.versions {
		var hash, dir string
		if err := tx.QueryRow(`SELECT coalesce(body->>'$.skill.hash',''),coalesce(body->>'$.skill.dir','') FROM resources WHERE id=? AND revision=?`, id, revision).Scan(&hash, &dir); err != nil {
			return errRoleChanged
		}
		if want, ok := p.hashes[id]; ok {
			info, _, err := inspectSkill(dir, "")
			if err != nil || info.Hash != want || hash != want {
				return errRoleChanged
			}
		}
	}
	return nil
}

func (b *Board) CommitRoleSkill(ctx context.Context, token, mode string) (string, error) {
	switch mode {
	case "library":
		return b.commitRoleSkill(token, "")
	case "export":
		parent, err := pickSkillFolder(ctx, "选择导出位置，将创建同名技能文件夹")
		if err != nil || parent == "" {
			return "", err
		}
		return b.commitRoleSkill(token, parent)
	default:
		return "", errors.New("请选择生成或导出")
	}
}

func (b *Board) commitRoleSkill(token, parent string) (string, error) {
	v, ok := b.rolePreviews.LoadAndDelete(token)
	if !ok {
		return "", errRolePreview
	}
	p := v.(*stagedRoleSkill)
	p.mu.Lock()
	defer p.mu.Unlock()
	p.timer.Stop()
	item := p.skill
	defer os.RemoveAll(item.Skill.Dir)
	if parent != "" {
		s, err := b.library()
		if err != nil {
			return "", err
		}
		tx, err := s.db.Begin()
		if err != nil {
			return "", err
		}
		defer tx.Rollback()
		if err = p.check(tx); err != nil {
			return "", err
		}
		return publishSkill(item, parent)
	}
	// Use the normal managed-skill save path and check both sources and
	// destination inside the same write transaction as the new resource.
	handle := b.rememberSkillPick(item.Skill.Dir)
	defer b.skillPicks.Delete(handle)
	item.Edits = &skillEdits{Import: handle}
	err := b.saveResource(item, func(tx *sql.Tx) error {
		if err := p.check(tx); err != nil {
			return err
		}
		var exists bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM resources WHERE body->>'kind'='Skill' AND body->>'name'=?)`, item.Name).Scan(&exists); err != nil {
			return err
		}
		if exists || item.Name == "codepaw" {
			return errors.New("同名技能已存在，请修改名称")
		}
		return nil
	}, nil)
	if err != nil {
		return "", err
	}
	return item.ID, nil
}
