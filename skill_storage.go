package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
)

// Swap only app-owned folders, after all DB constraints have been checked.
// Keep the old directory until the SQLite commit succeeds.
type skillSwap struct {
	dest, stage, previous string
	expected              string
	installed             bool
}

func (f *skillSwap) apply() error {
	if f.dest == "" {
		return nil
	}
	if _, err := os.Lstat(f.dest); err == nil {
		if f.stage != "" && f.expected == "" {
			return errConflict
		}
		prior := filepath.Join(filepath.Dir(f.dest), ".previous-"+uuid.NewString())
		if err = os.Rename(f.dest, prior); err != nil {
			return err
		}
		f.previous = prior
		// An editor may have saved a file after the initial read. Only
		// discard the exact version used to prepare the replacement.
		if f.expected != "" {
			info, _, e := inspectSkill(prior, "")
			if info.hasGit {
				return errors.New("技能目录中存在 Git 仓库，请移出后重试")
			}
			if e != nil || info.Hash != f.expected {
				return errSkillChanged
			}
		}
	} else if !os.IsNotExist(err) {
		return err
	} else if f.stage != "" && f.expected != "" {
		return errSkillChanged
	}
	if f.stage != "" {
		if err := os.Rename(f.stage, f.dest); err != nil {
			return err
		}
		f.installed = true
	}
	return nil
}
func (f *skillSwap) finish(err error) error {
	if err != nil {
		if f.installed {
			if e := os.Rename(f.dest, f.stage); e != nil {
				return errors.Join(err, e)
			}
		}
		if f.previous != "" {
			if e := os.Rename(f.previous, f.dest); e != nil {
				return errors.Join(err, e)
			}
		}
		if f.stage != "" {
			return errors.Join(err, os.RemoveAll(f.stage))
		}
	} else if f.previous != "" {
		return os.RemoveAll(f.previous)
	}
	return err
}

func (b *Board) editSkillFiles(stage string, edits *skillEdits) error {
	if edits == nil {
		return nil
	}
	root, err := os.OpenRoot(stage)
	if err != nil {
		return err
	}
	defer root.Close()
	for _, name := range edits.Remove {
		if !fs.ValidPath(name) || strings.ContainsAny(name, `\:`) || strings.EqualFold(name, "SKILL.md") {
			return errors.New("无效的附属文件名")
		}
		path := filepath.FromSlash(name)
		if fi, e := root.Lstat(path); e != nil || !fi.Mode().IsRegular() {
			return errors.New("待移除的附属文件不存在")
		}
		if err = root.Remove(path); err != nil {
			return err
		}
	}
	remaining := int64(skillLimit)
	for name, text := range edits.Inline {
		if !fs.ValidPath(name) || !filepath.IsLocal(name) || strings.ContainsAny(name, `\:`) || strings.EqualFold(name, "SKILL.md") || name == "." {
			return errors.New("无效的附属文件名")
		}
		for _, part := range strings.Split(name, "/") {
			if strings.EqualFold(part, ".git") || strings.HasSuffix(part, ".") || strings.HasSuffix(part, " ") {
				return errors.New("无效的附属文件名")
			}
		}
		remaining -= int64(len(text))
		if remaining < 0 {
			return errors.New("技能包不能超过 128 MB")
		}
		path := filepath.FromSlash(name)
		if err = root.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return err
		}
		if err = root.WriteFile(path, []byte(text), 0600); err != nil {
			return err
		}
	}
	for name, token := range edits.Add {
		group, file, found := strings.Cut(name, "/")
		if !found || (group != "scripts" && group != "references" && group != "assets" && group != "agents") || !filepath.IsLocal(file) || filepath.Base(file) != file || file == "." || file == ".." || strings.ContainsAny(file, `\/:`) {
			return errors.New("无效的附属文件名")
		}
		path, err := b.skillPickPath(token)
		if err != nil {
			return err
		}
		if fi, e := os.Lstat(path); e != nil || !fi.Mode().IsRegular() || filepath.Base(path) != file {
			return errors.New("请选择普通文件")
		}
		in, err := os.Open(path)
		if err != nil {
			return err
		}
		n, err := copySkillFile(in, filepath.Join(stage, group, file), remaining)
		in.Close()
		if err != nil {
			return err
		}
		remaining -= n
	}
	return nil
}

func validateSkillFields(r *resource) error {
	if r.Skill == nil || len(r.Fields) > 0 || r.Environment != "" {
		return errors.New("技能包只支持说明、指令和附属文件")
	}
	if utf8.RuneCountInString(r.Name) > 64 || !skillName.MatchString(r.Name) || !filepath.IsLocal(r.Name) {
		return errors.New("技能名称可用中文、小写字母和数字，词间可用单个连字符，最多 64 个字符")
	}
	if strings.TrimSpace(r.Skill.Description) == "" || strings.TrimSpace(r.Text) == "" {
		return errors.New("请填写技能说明和指令")
	}
	return nil
}

func (b *Board) prepareSkill(s *workspaceStore, r *resource, old resource, swap *skillSwap) error {
	if err := validateSkillFields(r); err != nil {
		return err
	}
	dir, err := s.skillDirectory(r.ID)
	if err != nil {
		return err
	}
	var src, expected string
	if old.ID != "" {
		if old.Skill == nil || old.Skill.Dir != dir {
			return errors.New("原技能目录无效")
		}
		src, expected = dir, old.Skill.Hash
		if r.Edits == nil && r.Name == old.Name && r.Text == old.Text && r.Skill.Description == old.Skill.Description {
			r.Skill = old.Skill
			return nil
		}
	} else if _, e := os.Lstat(dir); !os.IsNotExist(e) {
		return errors.New("同名技能目录已存在")
	}
	if r.Edits != nil && r.Edits.Import != "" {
		src, err = b.skillPickPath(r.Edits.Import)
		if err != nil {
			return err
		}
		if old.ID != "" && src != dir {
			return errors.New("请重新载入当前技能包")
		}
		expected = r.Skill.Hash
	} else if r.Skill.Hash != expected {
		return errConflict
	}
	if old.ID != "" {
		swap.expected = expected
	}

	swap.stage, err = os.MkdirTemp(filepath.Dir(dir), ".saving-")
	if err != nil {
		return err
	}
	var doc skillDocument
	if src != "" {
		var info skillInfo
		info, doc, err = inspectSkill(src, swap.stage)
		if err != nil {
			return err
		}
		if info.Hash != expected {
			return errSkillChanged
		}
	}
	if err = b.editSkillFiles(swap.stage, r.Edits); err != nil {
		return err
	}
	if doc.name != r.Name || doc.description != r.Skill.Description || doc.text != r.Text {
		data, e := doc.render(*r)
		if e != nil {
			return e
		}
		if err = os.WriteFile(filepath.Join(swap.stage, "SKILL.md"), data, 0600); err != nil {
			return err
		}
	}
	info, saved, err := inspectSkill(swap.stage, "")
	if err != nil {
		return err
	}
	if saved.name != r.Name || saved.description != r.Skill.Description {
		return errors.New("技能文件头写入后不一致，请检查名称和说明")
	}
	r.Text = saved.text
	info.Dir = dir
	r.Skill = &info
	r.Edits = nil
	swap.dest = dir
	return nil
}

// An installation is a standalone copy, never a link into the library.
func publishSkill(r resource, parent string) (string, error) {
	if r.Skill == nil || !skillName.MatchString(r.Name) || !filepath.IsLocal(r.Name) || !filepath.IsAbs(parent) {
		return "", errors.New("技能或目标目录无效")
	}
	if err := os.MkdirAll(parent, 0700); err != nil {
		return "", err
	}
	dest := filepath.Join(parent, r.Name)
	if _, err := os.Lstat(dest); !os.IsNotExist(err) {
		return "", fmt.Errorf("无法写入，目标可能已存在 · %s", dest)
	}
	stage, err := os.MkdirTemp(parent, ".export-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)
	info, _, err := inspectSkill(r.Skill.Dir, stage)
	if err != nil {
		return "", err
	}
	if info.Hash != r.Skill.Hash {
		return "", errSkillChanged
	}
	copied, _, err := inspectSkill(stage, "")
	if err != nil {
		return "", err
	}
	if copied.Hash != info.Hash {
		return "", errSkillChanged
	}
	if err = os.Rename(stage, dest); err != nil {
		return "", err
	}
	return dest, nil
}
func (b *Board) PublishSkill(ctx context.Context, id, revision, mode string) (string, error) {
	var parent string
	var err error
	switch mode {
	case "global":
		parent = codexHome()
	case "project":
		parent, err = pickSkillFolder(ctx, "选择要安装技能的项目")
	case "export":
		parent, err = pickSkillFolder(ctx, "选择导出位置，将创建同名技能文件夹")
	default:
		return "", errors.New("请选择安装或导出位置")
	}
	if err != nil || parent == "" {
		return "", err
	}
	return b.publishTo(id, revision, mode, parent)
}

func (b *Board) AppPublishSkill(id, grant string) (string, error) {
	params, err := b.appInputs(id, grant, "resources", "publish_skill")
	if err != nil {
		return "", err
	}
	path, _ := params["path"].(string)
	parent, err := projectDirectory(path)
	if err != nil {
		return "", err
	}
	mode, _ := params["mode"].(string)
	skill, _ := params["id"].(string)
	revision, _ := params["revision"].(string)
	if mode != "project" && mode != "export" {
		return "", errors.New("请选择安装或导出位置")
	}
	return b.publishTo(skill, revision, mode, parent)
}

func (b *Board) publishTo(id, revision, mode, parent string) (string, error) {
	if mode != "export" {
		dirs := []string{"skills"}
		if mode == "project" {
			dirs = []string{".agents", "skills"}
		}
		for _, name := range dirs {
			parent = filepath.Join(parent, name)
			if fi, e := os.Lstat(parent); e == nil && !fi.IsDir() {
				return "", errors.New("安装目录不可为链接或文件")
			}
		}
	}
	s, err := b.library()
	if err != nil {
		return "", err
	}
	r, err := s.getSkill(id)
	if err != nil {
		return "", err
	}
	if revision != r.Revision {
		return "", errConflict
	}
	return publishSkill(r, parent)
}
