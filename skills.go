package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/egoist/mygo"
	"github.com/google/uuid"
	"gopkg.in/yaml.v3"
)

// The workspace snapshot contains the instructions and file names, never the
// contents of scripts, references or binary assets.
type skillInfo struct {
	Description string   `json:"description"`
	Dir         string   `json:"dir"`
	Hash        string   `json:"hash"`
	Files       []string `json:"files"`
	hasGit      bool
}
type skillEdits struct {
	Inline map[string]string `json:"inline,omitempty"`
	Import string            `json:"import"`
	Remove []string          `json:"remove"`
	Add    map[string]string `json:"add"`
}

const skillLimit = 128 << 20

var skillName = regexp.MustCompile(`^[\p{Ll}\p{Lo}\p{Nd}]+(-[\p{Ll}\p{Lo}\p{Nd}]+)*$`)
var errSkillChanged = errors.New("技能包在磁盘上已更改，请从磁盘重新载入，核对后保存")

func (s *workspaceStore) skillDirectory(id string) (string, error) {
	u, err := uuid.Parse(id)
	if err != nil || u.String() != id {
		return "", errors.New("技能 ID 无效")
	}
	base := filepath.Join(s.dir, "Skills")
	if err = os.MkdirAll(base, 0700); err != nil {
		return "", err
	}
	if fi, err := os.Lstat(base); err != nil || !fi.IsDir() {
		return "", errors.New("技能目录不可用或为链接")
	}
	return filepath.Join(base, id), nil
}

// Keep additional front matter (including nested metadata) on edits. Unedited
// imports keep the original SKILL.md byte for byte.
type skillDocument struct {
	name, description, text string
	header                  yaml.Node
}

func readSkillDocument(data []byte) (d skillDocument, err error) {
	invalid := errors.New("SKILL.md 需要 UTF-8 正文和包含 name、description 的 YAML 文件头")
	if !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 || len(data) > 500000 {
		return d, invalid
	}
	text := strings.ReplaceAll(strings.TrimPrefix(string(data), "\ufeff"), "\r\n", "\n")
	first, rest, _ := strings.Cut(text, "\n")
	if strings.TrimSpace(first) != "---" {
		return d, invalid
	}
	for offset := 0; offset < len(rest); {
		line, body, more := strings.Cut(rest[offset:], "\n")
		if strings.TrimRight(line, " \t") == "---" {
			if yaml.Unmarshal([]byte(rest[:offset]), &d.header) != nil || len(d.header.Content) != 1 || d.header.Content[0].Kind != yaml.MappingNode {
				return d, invalid
			}
			nodes := d.header.Content[0].Content
			for i := 0; i < len(nodes); i += 2 {
				key, value := nodes[i].Value, nodes[i+1]
				if key != "name" && key != "description" {
					continue
				}
				if value.Kind != yaml.ScalarNode || strings.TrimSpace(value.Value) == "" {
					return d, invalid
				}
				if key == "name" && d.name == "" {
					d.name = value.Value
				} else if key == "description" && d.description == "" {
					d.description = value.Value
				} else {
					return d, invalid
				}
			}
			if d.name == "" || d.description == "" || strings.TrimSpace(body) == "" {
				return d, invalid
			}
			d.text = body
			return d, nil
		}
		if !more {
			break
		}
		offset += len(line) + 1
	}
	return d, invalid
}
func (d skillDocument) render(r resource) ([]byte, error) {
	if len(d.header.Content) == 0 {
		if err := d.header.Encode(map[string]string{"name": r.Name, "description": r.Skill.Description}); err != nil {
			return nil, err
		}
	} else {
		nodes := d.header.Content[0].Content
		for i := 0; i < len(nodes); i += 2 {
			switch nodes[i].Value {
			case "name":
				nodes[i+1].SetString(r.Name)
			case "description":
				nodes[i+1].SetString(r.Skill.Description)
			}
		}
	}
	header, err := yaml.Marshal(&d.header)
	if err != nil {
		return nil, err
	}
	data := []byte("---\n" + string(header) + "---\n" + r.Text)
	if len(data) > 500000 {
		return nil, errors.New("SKILL.md 不能超过 500 KB")
	}
	return data, nil
}

func copySkillFile(in *os.File, dest string, limit int64) (int64, error) {
	info, err := in.Stat()
	if err != nil {
		return 0, err
	}
	if !info.Mode().IsRegular() || info.Size() > limit {
		return 0, errors.New("技能包仅支持普通文件，合计不能超过 128 MB")
	}
	if err = os.MkdirAll(filepath.Dir(dest), 0700); err != nil {
		return 0, err
	}
	out, err := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600|info.Mode().Perm()&0100)
	if err != nil {
		return 0, err
	}
	n, err := io.Copy(out, io.LimitReader(in, limit+1))
	if e := out.Close(); err == nil {
		err = e
	}
	if n != info.Size() && err == nil {
		err = errSkillChanged
	}
	return n, err
}

// Walk in lexical order. A manifest is bound to both names and file contents.
// The optional destination is always an empty directory created by CodePaw.
func inspectSkill(dir, dest string) (skillInfo, skillDocument, error) {
	info := skillInfo{Dir: dir, Files: []string{}}
	var doc skillDocument
	if fi, err := os.Lstat(dir); err != nil || !fi.IsDir() || !filepath.IsAbs(dir) {
		return info, doc, errors.New("找不到技能文件夹，或目录为链接")
	}
	if dest != "" {
		if rel, err := filepath.Rel(dir, dest); err == nil && filepath.IsLocal(rel) {
			return info, doc, errors.New("不能将技能复制到自身目录中")
		}
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return info, doc, err
	}
	defer root.Close()
	if fi, e := root.Lstat("SKILL.md"); e != nil || !fi.Mode().IsRegular() {
		return info, doc, errors.New("请选择直接包含 SKILL.md 的技能文件夹")
	}
	h := sha256.New()
	var size int64
	err = fs.WalkDir(root.FS(), ".", func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			if strings.EqualFold(entry.Name(), ".git") {
				info.hasGit = true
				return fs.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() || !filepath.IsLocal(name) {
			return fmt.Errorf("不支持链接或特殊文件 · %s", name)
		}
		f, err := root.Open(filepath.FromSlash(name))
		if err != nil {
			return err
		}
		defer f.Close()
		fi, err := f.Stat()
		if err != nil {
			return err
		}
		size += fi.Size()
		if !fi.Mode().IsRegular() || size > skillLimit || (name != "SKILL.md" && len(info.Files) >= 4096) {
			return errors.New("技能包最多包含 4096 个附属文件，合计不能超过 128 MB")
		}
		fmt.Fprintf(h, "%q %d\n", name, fi.Size())
		if name == "SKILL.md" {
			data, e := io.ReadAll(io.LimitReader(f, 500001))
			if e != nil {
				return e
			}
			if doc, e = readSkillDocument(data); e != nil {
				return e
			}
			h.Write(data)
		} else {
			info.Files = append(info.Files, name)
			n, e := io.Copy(h, io.LimitReader(f, fi.Size()+1))
			if e != nil {
				return e
			}
			if n != fi.Size() {
				return errSkillChanged
			}
		}
		if dest != "" {
			if _, err = f.Seek(0, io.SeekStart); err != nil {
				return err
			}
			_, err = copySkillFile(f, filepath.Join(dest, filepath.FromSlash(name)), fi.Size())
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err == nil && doc.name == "" {
		err = errors.New("请选择直接包含 SKILL.md 的技能文件夹")
	}
	info.Description = doc.description
	info.Hash = fmt.Sprintf("%x", h.Sum(nil))
	return info, doc, err
}

func checkSkill(r resource) error {
	if r.Skill == nil {
		return errors.New("技能引用已失效")
	}
	info, _, err := inspectSkill(r.Skill.Dir, "")
	if err != nil {
		return err
	}
	if info.Hash != r.Skill.Hash {
		return errSkillChanged
	}
	return nil
}
func (s *workspaceStore) getSkill(id string) (r resource, err error) {
	var raw string
	if s.db.QueryRow("SELECT body FROM resources WHERE id=? AND body->>'kind'='Skill'", id).Scan(&raw) != nil || json.Unmarshal([]byte(raw), &r) != nil || r.Skill == nil {
		return r, errors.New("技能不存在，请重新选择")
	}
	dir, err := s.skillDirectory(id)
	if err != nil || dir != r.Skill.Dir {
		return r, errors.New("技能目录无效")
	}
	return r, nil
}
func (b *Board) ValidateSkills(hashes map[string]string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	for id, hash := range hashes {
		r, err := s.getSkill(id)
		if err != nil {
			return err
		}
		if hash != r.Skill.Hash {
			return errConflict
		}
		if err = checkSkill(r); err != nil {
			return fmt.Errorf("%s · %w", r.Name, err)
		}
	}
	return nil
}

// Pickers issue opaque handles. A resource save cannot use a path supplied
// by the WebView to read an arbitrary directory or a local file.
type skillPick struct {
	path  string
	until time.Time
}

func (b *Board) rememberSkillPick(path string) string {
	now := time.Now()
	b.skillPicks.Range(func(k, v any) bool {
		if v.(skillPick).until.Before(now) {
			b.skillPicks.Delete(k)
		}
		return true
	})
	token := uuid.NewString()
	b.skillPicks.Store(token, skillPick{path, now.Add(12 * time.Hour)})
	return token
}
func (b *Board) skillPickPath(token string) (string, error) {
	v, ok := b.skillPicks.Load(token)
	if !ok || time.Now().After(v.(skillPick).until) {
		return "", errors.New("所选文件已失效，请重新选择")
	}
	return v.(skillPick).path, nil
}
func pickSkillFolder(ctx context.Context, title string) (string, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Parent: mygo.CallerWindow(ctx), Title: title, Directory: true})
	if err != nil || len(paths) == 0 || paths[0] == "" {
		return "", err
	}
	return filepath.Clean(paths[0]), nil
}
func (b *Board) ReadSkill(ctx context.Context, id string) (*resource, error) {
	var dir string
	var err error
	if id == "" {
		dir, err = pickSkillFolder(ctx, "选择包含 SKILL.md 的技能文件夹")
		if err != nil || dir == "" {
			return nil, err
		}
	} else {
		s, e := b.library()
		if e != nil {
			return nil, e
		}
		r, e := s.getSkill(id)
		if e != nil {
			return nil, e
		}
		dir = r.Skill.Dir
	}
	return b.readSkillFolder(dir)
}

func (b *Board) readSkillFolder(dir string) (*resource, error) {
	info, doc, err := inspectSkill(dir, "")
	if err != nil {
		return nil, err
	}
	return &resource{Kind: "Skill", Name: doc.name, Text: doc.text, Skill: &info, Edits: &skillEdits{Import: b.rememberSkillPick(dir)}}, nil
}
func (b *Board) SkillFileText(id, hash, file string) (string, error) {
	s, err := b.library()
	if err != nil {
		return "", err
	}
	r, err := s.getSkill(id)
	if err != nil {
		return "", err
	}
	info, _, err := inspectSkill(r.Skill.Dir, "")
	if err != nil {
		return "", err
	}
	if info.Hash != hash {
		return "", errSkillChanged
	}
	if !slices.Contains(info.Files, file) {
		return "", errors.New("附属文件不存在")
	}
	root, err := os.OpenRoot(r.Skill.Dir)
	if err != nil {
		return "", err
	}
	defer root.Close()
	return limitedText(root, filepath.FromSlash(file), skillLimit)
}

func (b *Board) AppReadSkillFolder(id, grant string) (*resource, error) {
	params, err := b.appInputs(id, grant, "resources", "import_skill", "preview_skill")
	if err != nil {
		return nil, err
	}
	path, _ := params["path"].(string)
	dir, err := projectDirectory(path)
	if err != nil {
		return nil, err
	}
	return b.readSkillFolder(dir)
}

// Native attachments use the same picked-file tokens and storage checks as the editor.
func (b *Board) AppSkillFiles(id, grant string) (map[string]string, error) {
	params, err := b.appInputs(id, grant, "resources", "create_skill", "update_skill", "duplicate_skill")
	if err != nil {
		return nil, err
	}
	sources, ok := params["addFilePaths"].(object)
	if !ok {
		return nil, errors.New("请指定附属文件路径")
	}
	files := make(map[string]string, len(sources))
	for name, raw := range sources {
		path, _ := raw.(string)
		if !filepath.IsAbs(path) || filepath.Base(path) != filepath.Base(name) {
			return nil, errors.New("请提供对应附属文件的绝对路径")
		}
		files[name] = b.rememberSkillPick(path)
	}
	return files, nil
}

func (b *Board) PickSkillFiles(ctx context.Context) (map[string]string, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Parent: mygo.CallerWindow(ctx), Title: "添加技能附属文件", Multiple: true})
	if err != nil {
		return nil, err
	}
	result := map[string]string{}
	for _, path := range paths {
		name := filepath.Base(path)
		if result[name] != "" {
			return nil, errors.New("请分别添加同名文件")
		}
		result[name] = b.rememberSkillPick(path)
	}
	return result, nil
}
