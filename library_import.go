package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"time"

	"github.com/egoist/mygo"
	"github.com/google/uuid"
)

type libraryEntry struct {
	Kind     string `json:"kind"`
	Name     string `json:"name"`
	Local    string `json:"local,omitempty"`
	revision string
}
type libraryPreview struct {
	Token    string         `json:"token"`
	File     string         `json:"file"`
	Items    []libraryEntry `json:"items"`
	Detached []string       `json:"detached,omitempty"`
}

type libraryImport struct {
	dir      string
	manifest libraryManifest
	entries  []libraryEntry
	timer    *time.Timer
}

func (b *Board) PreviewLibraryImport(ctx context.Context) (*libraryPreview, error) {
	files, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Parent: mygo.CallerWindow(ctx), Title: "选择 CodePaw 备份", Filters: []mygo.FileFilter{{Name: "CodePaw 备份", Extensions: []string{"zip"}}}})
	if err != nil || len(files) == 0 || files[0] == "" {
		return nil, err
	}
	return b.previewLibrary(ctx, files[0])
}

// Only the native picker supplies a path. The UI receives a single-use handle
// to the checked snapshot, never a writable location or a raw import payload.
func (b *Board) previewLibrary(ctx context.Context, archive string) (*libraryPreview, error) {
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp(s.dir, ".import-library-")
	if err != nil {
		return nil, err
	}
	keep := false
	defer func() {
		if !keep {
			os.RemoveAll(dir)
		}
	}()
	if err = extractZip(ctx, archive, dir, libraryLimit, libraryFiles); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "library.json")
	stat, err := os.Lstat(path)
	if err != nil || !stat.Mode().IsRegular() || stat.Size() > manifestLimit {
		return nil, errors.New("请选择含有效 library.json 的 CodePaw 备份")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	job := &libraryImport{dir: dir}
	m := &job.manifest
	if json.Unmarshal(data, m) != nil || m.Format != libraryFormat || m.Version != libraryVersion {
		return nil, errors.New("备份格式或版本不受支持，请检查文件和 CodePaw 版本")
	}
	if err = m.validate(); err != nil {
		return nil, err
	}
	for i, r := range m.Resources {
		if r.Kind != "Skill" {
			continue
		}
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		verified, e := verifyLibrarySkill(filepath.Join(dir, "Skills", r.ID), r)
		if e != nil {
			return nil, e
		}
		// The UUID has already been validated. Don't create the destination
		// directory until confirmation.
		verified.Dir = filepath.Join(s.dir, "Skills", r.ID)
		m.Resources[i].Skill = &verified
	}

	// Exercise the same constraints as the real import, without publishing
	// files or advancing the workspace generation.
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	job.entries, _, err = job.merge(tx)
	tx.Rollback()
	if err != nil {
		return nil, err
	}
	id := uuid.NewString()
	job.timer = time.AfterFunc(30*time.Minute, func() { b.ReleaseLibraryImport(id) })
	b.libraryJobs.Store(id, job)
	keep = true
	return &libraryPreview{Token: id, File: filepath.Base(archive), Items: job.entries, Detached: m.Detached}, nil
}

func (b *Board) ReleaseLibraryImport(token string) {
	if v, ok := b.libraryJobs.LoadAndDelete(token); ok {
		job := v.(*libraryImport)
		job.timer.Stop()
		os.RemoveAll(job.dir)
	}
}

// Require a self-contained graph. An archive must not acquire additional local
// references by guessing identifiers or supplying an MCP definition.
func (m *libraryManifest) validate() error {
	if len(m.Resources)+len(m.Roles) == 0 {
		return errors.New("备份中没有资源、角色或 Skills")
	}
	byID := map[string]resource{}
	for _, r := range m.Resources {
		if err := validateResource(&r); err != nil {
			return err
		}
		if _, ok := byID[r.ID]; ok || strings.HasPrefix(r.ID, "codepaw:") || r.Kind == "MCP" || r.MCP != nil || len(r.MCPTools) > 0 || r.Edits != nil {
			return fmt.Errorf("存在重复或不可导入的资源 · %s", r.Name)
		}
		if r.Kind == "Skill" {
			id, e := uuid.Parse(r.ID)
			if e != nil || id.String() != r.ID || len(r.Refs) > 0 || r.Skill == nil || r.Skill.Dir != "" {
				return fmt.Errorf("技能清单无效 · %s", r.Name)
			}
			if err := validateSkillFields(&r); err != nil {
				return err
			}
		} else if r.Skill != nil || r.Kind == "分组" && len(r.Refs) > 0 {
			return fmt.Errorf("资源类型无效 · %s", r.Name)
		}
		byID[r.ID] = r
	}
	// Parents and referenced resources (including parameter defaults) must
	// be inserted before their dependents, independent of the export order.
	ordered := make([]resource, 0, len(m.Resources))
	seen := map[string]bool{}
	var visit func(string) error
	visit = func(id string) error {
		if done, ok := seen[id]; ok {
			if !done {
				return errors.New("备份中的分组或资源存在循环引用")
			}
			return nil
		}
		r, ok := byID[id]
		if !ok {
			return errors.New("备份中缺少关联资源")
		}
		seen[id] = false
		if r.Parent != "" {
			if byID[r.Parent].Kind != "分组" {
				return fmt.Errorf("缺少上级分组 · %s", r.Name)
			}
			if err := visit(r.Parent); err != nil {
				return err
			}
		}
		for _, dep := range withDefaults(r.Refs, r.Params) {
			if byID[dep].Kind == "分组" {
				return fmt.Errorf("不能引用分组 · %s", r.Name)
			}
			if err := visit(dep); err != nil {
				return err
			}
		}
		seen[id] = true
		ordered = append(ordered, r)
		return nil
	}
	for _, r := range m.Resources {
		if err := visit(r.ID); err != nil {
			return err
		}
	}
	m.Resources = ordered
	roles := map[string]bool{}
	for i := range m.Roles {
		r := &m.Roles[i]
		if err := validateRole(r); err != nil {
			return err
		}
		if roles[r.ID] || strings.HasPrefix(r.ID, "codepaw:") {
			return fmt.Errorf("角色 ID 无效或重复 · %s", r.Name)
		}
		roles[r.ID] = true
		for _, g := range r.Groups {
			for _, id := range g.Members {
				if _, ok := byID[id]; !ok || byID[id].Kind == "分组" {
					return fmt.Errorf("角色缺少关联资源 · %s", r.Name)
				}
			}
		}
	}
	return nil
}

func (job *libraryImport) merge(tx *sql.Tx) ([]libraryEntry, []skillSwap, error) {
	var entries []libraryEntry
	var swaps []skillSwap
	for _, r := range job.manifest.Resources {
		entry := libraryEntry{Kind: r.Kind, Name: r.Name}
		var kind string
		err := tx.QueryRow("SELECT body->>'name',body->>'kind',revision FROM resources WHERE id=?", r.ID).Scan(&entry.Local, &kind, &entry.revision)
		if err == sql.ErrNoRows {
			r.Revision = uuid.NewString()
			if err = storeResourceTx(tx, r, ""); err != nil {
				return nil, nil, fmt.Errorf("%s · %w", r.Name, err)
			}
			if r.Kind == "Skill" {
				swaps = append(swaps, skillSwap{stage: filepath.Join(job.dir, "Skills", r.ID), dest: r.Skill.Dir})
			}
		} else if err != nil {
			return nil, nil, err
		} else if kind != r.Kind && (kind == "MCP" || kind == "分组" || kind == "Skill" || r.Kind == "分组" || r.Kind == "Skill") {
			return nil, nil, fmt.Errorf("与本机资源类型冲突 · %s", r.Name)
		}
		entries = append(entries, entry)
	}
	for _, r := range job.manifest.Roles {
		entry := libraryEntry{Kind: "角色", Name: r.Name}
		err := tx.QueryRow("SELECT body->>'name',revision FROM roles WHERE id=?", r.ID).Scan(&entry.Local, &entry.revision)
		if err == sql.ErrNoRows {
			r.Revision = uuid.NewString()
			if err = saveRoleTx(tx, r, ""); err != nil {
				return nil, nil, fmt.Errorf("%s · %w", r.Name, err)
			}
		} else if err != nil {
			return nil, nil, err
		}
		entries = append(entries, entry)
	}
	return entries, swaps, nil
}

func (b *Board) MergeLibrary(token string) error {
	v, ok := b.libraryJobs.LoadAndDelete(token)
	if !ok {
		return errors.New("预览已失效，请重新选择备份")
	}
	job := v.(*libraryImport)
	job.timer.Stop()
	defer os.RemoveAll(job.dir)
	s, err := b.library()
	if err != nil {
		return err
	}
	for _, r := range job.manifest.Resources {
		if r.Kind == "Skill" {
			if _, err = verifyLibrarySkill(filepath.Join(job.dir, "Skills", r.ID), r); err != nil {
				return err
			}
			dest, err := s.skillDirectory(r.ID)
			if err != nil {
				return err
			}
			if dest != r.Skill.Dir {
				return errConflict
			}
		}
	}
	var files []skillSwap
	err = s.write(func(tx *sql.Tx) error {
		entries, swaps, err := job.merge(tx)
		if err != nil {
			return err
		}
		if !reflect.DeepEqual(entries, job.entries) {
			return errors.New("预览后本机资料已变化，请重新选择备份")
		}
		files = swaps
		for i := range files {
			if err = files[i].apply(); err != nil {
				return err
			}
		}
		return nil
	})
	for i := len(files) - 1; i >= 0; i-- {
		err = files[i].finish(err)
	}
	return err
}
