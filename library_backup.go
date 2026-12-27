package main

import (
	"archive/zip"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	libraryFormat  = "codepaw-library"
	libraryVersion = 1
	libraryLimit   = 512 << 20
	libraryFiles   = 65536
	manifestLimit  = 32 << 20
)

type libraryManifest struct {
	Format    string     `json:"format"`
	Version   int        `json:"version"`
	Resources []resource `json:"resources"`
	Roles     []role     `json:"roles"`
	Detached  []string   `json:"detached,omitempty"`
}

type libraryExport struct {
	Path     string   `json:"path"`
	Detached []string `json:"detached,omitempty"`
}

// Take both collections from one SQLite snapshot. Never read service connection
// data, workspace settings, tasks, thread bindings or drafts into the archive.
func readLibrary(tx *sql.Tx) (libraryManifest, error) {
	m := libraryManifest{Format: libraryFormat, Version: libraryVersion, Resources: []resource{}, Roles: []role{}}
	rows, err := tx.Query("SELECT id,body->>'name' FROM resources WHERE body->>'kind'='MCP'")
	if err != nil {
		return m, err
	}
	services := map[string]string{}
	defer rows.Close()
	for rows.Next() {
		var id, name string
		if err = rows.Scan(&id, &name); err != nil {
			return m, err
		}
		services[id] = name
	}
	if err = rows.Err(); err != nil {
		return m, err
	}
	detach := func(owner string, ids []string) []string {
		return slices.DeleteFunc(ids, func(id string) bool {
			name, ok := services[id]
			if ok {
				m.Detached = append(m.Detached, owner+" · "+name)
			}
			return ok
		})
	}
	items, err := snapshotRows(tx, "SELECT body FROM resources WHERE body->>'kind'<>'MCP' ORDER BY rowid")
	if err != nil {
		return m, err
	}
	for _, raw := range items {
		var r resource
		if err = json.Unmarshal(raw, &r); err != nil {
			return m, err
		}
		r.MCP, r.MCPTools, r.Edits = nil, nil, nil
		r.Refs = detach(r.Name, r.Refs)
		m.Resources = append(m.Resources, r)
	}
	items, err = snapshotRows(tx, roleQuery+" ORDER BY r.rowid")
	if err != nil {
		return m, err
	}
	for _, raw := range items {
		var r role
		if err = json.Unmarshal(raw, &r); err != nil {
			return m, err
		}
		for i, g := range r.Groups {
			r.Groups[i].Members = detach(r.Name, g.Members)
		}
		for i, p := range r.Description {
			if name, ok := services[p.ResourceID]; ok {
				r.Description[i] = rolePart{Text: name}
			}
		}
		m.Roles = append(m.Roles, r)
	}
	return m, nil
}

func (b *Board) ExportLibrary(ctx context.Context) (*libraryExport, error) {
	folder, err := pickSkillFolder(ctx, "选择备份位置，将创建 CodePaw ZIP 文件")
	if err != nil || folder == "" {
		return nil, err
	}
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	return s.exportLibrary(ctx, folder)
}

func (s *workspaceStore) exportLibrary(ctx context.Context, folder string) (*libraryExport, error) {
	if rel, err := filepath.Rel(filepath.Join(s.dir, "Skills"), folder); err == nil && filepath.IsLocal(rel) {
		return nil, errors.New("请将备份保存到技能目录之外")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	m, err := readLibrary(tx)
	tx.Rollback()
	if err != nil {
		return nil, err
	}
	if len(m.Resources)+len(m.Roles) == 0 {
		return nil, errors.New("暂无可备份的资源、角色或 Skills")
	}
	stage, err := os.MkdirTemp(s.dir, ".export-library-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(stage)
	var size int64
	var count int
	for _, r := range m.Resources {
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		if r.Kind != "Skill" {
			continue
		}
		src, e := s.skillDirectory(r.ID)
		if e != nil || r.Skill == nil || src != r.Skill.Dir {
			return nil, fmt.Errorf("技能目录无效 · %s", r.Name)
		}
		dst := filepath.Join(stage, "Skills", r.ID)
		info, _, e := inspectSkill(src, dst)
		if e != nil {
			return nil, fmt.Errorf("%s · %w", r.Name, e)
		}
		if info.Hash != r.Skill.Hash {
			return nil, fmt.Errorf("%s · %w", r.Name, errSkillChanged)
		}
		r.Skill.Dir = ""
		// Verify the actual copy, including files edited during the snapshot.
		if _, e = verifyLibrarySkill(dst, r); e != nil {
			return nil, e
		}
		err = filepath.WalkDir(dst, func(path string, d fs.DirEntry, e error) error {
			if e != nil {
				return e
			}
			fi, e := d.Info()
			if e != nil {
				return e
			}
			count++
			if !d.IsDir() {
				size += fi.Size()
			}
			key, e := filepath.Rel(stage, path)
			if e != nil || len(key) > 1024 || strings.TrimRight(key, ". ") != key {
				return fmt.Errorf("技能路径过长或无效 · %s", r.Name)
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
		if size > libraryLimit || count+2 > libraryFiles {
			return nil, errors.New("备份最多支持 512 MB 内容和 65,536 个文件及目录")
		}
	}
	raw, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	if len(raw) > manifestLimit || size+int64(len(raw)) > libraryLimit {
		return nil, errors.New("资料清单不能超过 32 MB，备份总内容不能超过 512 MB")
	}
	if err = os.WriteFile(filepath.Join(stage, "library.json"), raw, 0600); err != nil {
		return nil, err
	}
	name := "CodePaw-" + time.Now().Format("20060102-150405") + "-" + uuid.NewString()[:8] + ".zip"
	dest := filepath.Join(folder, name)
	out, err := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return nil, err
	}
	w := zip.NewWriter(out)
	err = errors.Join(w.AddFS(os.DirFS(stage)), w.Close(), out.Close(), ctx.Err())
	if err != nil {
		os.Remove(dest)
		return nil, err
	}
	return &libraryExport{Path: dest, Detached: m.Detached}, nil
}

func verifyLibrarySkill(dir string, r resource) (skillInfo, error) {
	info, doc, err := inspectSkill(dir, "")
	if err != nil {
		return info, fmt.Errorf("%s · %w", r.Name, err)
	}
	if info.hasGit || info.Hash != r.Skill.Hash || doc.name != r.Name || doc.text != r.Text || doc.description != r.Skill.Description {
		return info, fmt.Errorf("技能文件与清单不一致 · %s", r.Name)
	}
	return info, nil
}
