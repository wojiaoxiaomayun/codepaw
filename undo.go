package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf8"
)

// Undo is a capability issued by the native process, never a patch or a path
// supplied for writing by the webview. Keep the original bytes in memory only.
const projectTextLimit = 4 << 20
const undoMemoryLimit = 64 << 20

type fileVersion struct {
	exists bool
	mode   fs.FileMode
	data   []byte
}

func (v fileVersion) same(other fileVersion) bool {
	return v.exists == other.exists && v.mode == other.mode && bytes.Equal(v.data, other.data)
}

func projectRelativePath(cwd, name string) string {
	if filepath.IsAbs(name) {
		var err error
		name, err = filepath.Rel(cwd, name)
		if err != nil {
			return ""
		}
	}
	if !filepath.IsLocal(name) || name == "." || strings.Contains(name, ":") {
		return ""
	}
	for _, part := range strings.Split(filepath.ToSlash(name), "/") {
		name := strings.TrimRight(part, " .")
		if part == "" || part == ".." || strings.EqualFold(name, ".git") || strings.EqualFold(name, ".svn") {
			return ""
		}
	}
	return filepath.ToSlash(filepath.Clean(name))
}

func readVersion(root *os.Root, path string) (fileVersion, error) {
	v, err := readProjectFile(root, path, projectTextLimit)
	if err == nil && (!utf8.Valid(v.data) || bytes.IndexByte(v.data, 0) >= 0) {
		return fileVersion{}, errors.New("仅支持 4 MB 以内的 UTF-8 文本文件")
	}
	return v, err
}

// Both snapshots and previews must reject links, including parent directories.
func readProjectFile(root *os.Root, path string, limit int64) (fileVersion, error) {
	var v fileVersion
	if path == "" {
		return v, errors.New("文件不在项目内")
	}
	for dir := filepath.Dir(path); dir != "."; dir = filepath.Dir(dir) {
		info, err := root.Lstat(dir)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil || !info.IsDir() || info.Mode()&fs.ModeSymlink != 0 {
			return v, errors.New("不支持链接目录")
		}
	}
	info, err := root.Lstat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return v, nil
	}
	if err != nil || !info.Mode().IsRegular() {
		return v, errors.New("仅支持项目内的普通文件")
	}
	if info.Size() > limit {
		return v, fmt.Errorf("文件超过 %d MB", limit>>20)
	}
	f, err := root.Open(path)
	if err != nil {
		return v, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return v, err
	}
	if int64(len(data)) > limit {
		return v, fmt.Errorf("文件超过 %d MB", limit>>20)
	}
	return fileVersion{true, info.Mode().Perm(), data}, nil
}

type fileUndo struct {
	before, after fileVersion
}
type turnUndo struct {
	cwd, id string
	diff    string
	files   map[string]*fileUndo
	blocked map[string]bool
	moves   map[string]string
	seen    map[string]bool
	size    int
}

type undoJournal struct {
	mu       sync.Mutex
	projects map[string]string
	active   map[string]*turnUndo
	recent   []*turnUndo
}

func (j *undoJournal) bind(thread, cwd string) {
	if thread == "" || !filepath.IsAbs(cwd) {
		return
	}
	j.mu.Lock()
	defer j.mu.Unlock()
	if j.projects == nil {
		j.projects = map[string]string{}
		j.active = map[string]*turnUndo{}
	}
	j.projects[thread] = filepath.Clean(cwd)
}

type patchEvent struct {
	Path string
	Kind struct {
		Type, MovePath string
		Move           string `json:"move_path"`
	}
	Diff string
}

func (t *turnUndo) capture(root *os.Root, ch patchEvent, started bool) {
	path := projectRelativePath(t.cwd, ch.Path)
	dest := ch.Kind.Move
	if dest == "" {
		dest = ch.Kind.MovePath
	}
	paths := []string{path}
	if dest != "" {
		dest = projectRelativePath(t.cwd, dest)
		if dest == "" || path == "" || strings.EqualFold(path, dest) {
			t.blocked[path] = true
			t.blocked[dest] = true
			return
		}
		paths = append(paths, dest)
		t.moves[dest] = path
	}
	for _, p := range paths {
		if p == "" || t.blocked[p] {
			continue
		}
		file := t.files[p]
		v, err := readVersion(root, p)
		if err != nil || t.size+len(v.data) > undoMemoryLimit {
			t.blocked[p] = true
			continue
		}
		if started {
			if file == nil {
				t.files[p] = &fileUndo{v, v}
				t.size += len(v.data)
			} else if !file.after.same(v) {
				// A different editor changed this file between two commands.
				t.blocked[p] = true
			}
			continue
		}
		if file == nil {
			t.blocked[p] = true
			continue
		}
		file.after = v
		t.size += len(v.data)
		removed := p == path && (ch.Kind.Type == "delete" || dest != "")
		if removed == v.exists {
			t.blocked[p] = true
		}
	}
}

// Observe the server event before delivering it to the webview. No files are
// touched when browsing old conversations or receiving a rejected patch.
func (j *undoJournal) observe(line string) string {
	if line == `{"method":"codepaw/offline","params":{}}` {
		j.mu.Lock()
		clear(j.active)
		j.mu.Unlock()
		return line
	}
	if !strings.Contains(line, "turn/started") && !strings.Contains(line, "turn/completed") && !strings.Contains(line, "turn/diff/updated") &&
		!((strings.Contains(line, "item/started") || strings.Contains(line, "item/completed")) && strings.Contains(line, "fileChange")) {
		return line
	}
	var event struct {
		Method string
		Params struct {
			ThreadID, TurnID string
			Diff             string
			Turn             struct{ ID string }
			Item             struct {
				Type, ID, Status string
				Changes          []patchEvent
			}
		}
	}
	if json.Unmarshal([]byte(line), &event) != nil {
		return line
	}
	p := event.Params
	j.mu.Lock()
	defer j.mu.Unlock()
	cwd := j.projects[p.ThreadID]
	if cwd == "" {
		return line
	}
	if event.Method == "turn/started" {
		j.active[p.ThreadID] = &turnUndo{cwd: cwd, id: p.Turn.ID, files: map[string]*fileUndo{}, blocked: map[string]bool{}, moves: map[string]string{}, seen: map[string]bool{}}
		return line
	}
	t := j.active[p.ThreadID]
	if t == nil || (p.TurnID != "" && t.id != p.TurnID) {
		return line
	}
	switch event.Method {
	case "turn/diff/updated":
		t.diff = ""
		if len(p.Diff) <= 16<<20 {
			t.diff = p.Diff
		}
	case "item/started", "item/completed":
		started := event.Method == "item/started"
		if p.Item.Type != "fileChange" || (!started && p.Item.Status != "completed") || t.seen[p.Item.ID] {
			return line
		}
		if !started {
			t.seen[p.Item.ID] = true
		}
		root, err := os.OpenRoot(cwd)
		if err != nil {
			return line
		}
		defer root.Close()
		for _, ch := range p.Item.Changes {
			t.capture(root, ch, started)
		}
	case "turn/completed":
		if p.Turn.ID != t.id {
			return line
		}
		delete(j.active, p.ThreadID)
		t.verifyDiff()
		for path, f := range t.files {
			if t.blocked[path] || f.before.same(f.after) {
				delete(t.files, path)
			}
		}
		for to, from := range t.moves {
			if t.files[to] == nil || t.files[from] == nil {
				delete(t.files, to)
				delete(t.files, from)
			}
		}
		if len(t.files) == 0 {
			return line
		}
		t.id = rand.Text()
		j.recent = append(j.recent, t)
		size := 0
		for i := len(j.recent) - 1; i >= 0; i-- {
			size += j.recent[i].size
			if size > undoMemoryLimit || len(j.recent)-i > 32 {
				clear(j.recent[:i+1])
				j.recent = j.recent[i+1:]
				break
			}
		}
		paths := make([]string, 0, len(t.files))
		for path := range t.files {
			paths = append(paths, path)
		}
		meta, _ := json.Marshal(object{"id": t.id, "paths": paths})
		var payload map[string]json.RawMessage
		if json.Unmarshal([]byte(line), &payload) == nil {
			payload["codePawUndo"] = meta
			if raw, err := json.Marshal(payload); err == nil {
				return string(raw)
			}
		}
	}
	return line
}

var errUndoChanged = errors.New("文件已被后续修改，无法安全撤销")

func (b *Board) Undo(id string, paths []string) error {
	if !b.gitWrite.TryLock() {
		return errors.New("项目正在执行其他写入操作")
	}
	defer b.gitWrite.Unlock()
	j := &b.undo
	j.mu.Lock()
	defer j.mu.Unlock()
	for _, t := range j.recent {
		if t.id != id {
			continue
		}
		for _, active := range j.active {
			if strings.EqualFold(active.cwd, t.cwd) {
				return errors.New("项目中仍有任务在运行，请稍后重试")
			}
		}
		return t.restore(paths)
	}
	return errors.New("本轮快照已失效，文件未更改")
}

// Preflight the entire requested set before any mutation. Publish with an
// exclusive create so a concurrent save can never be silently overwritten.
func (t *turnUndo) restore(paths []string) error {
	if len(paths) == 0 {
		return errors.New("没有选择文件")
	}
	root, err := os.OpenRoot(t.cwd)
	if err != nil {
		return err
	}
	defer root.Close()
	selected := map[string]bool{}
	var changes []projectFileChange
	for _, path := range paths {
		if t.files[path] == nil || selected[path] {
			return errors.New("文件没有可用快照或已撤销")
		}
		selected[path] = true
		current, err := readVersion(root, path)
		if err != nil || !t.files[path].after.same(current) {
			return fmt.Errorf("%s · %w", path, errUndoChanged)
		}
		changes = append(changes, projectFileChange{path, current, t.files[path].before})
	}
	for to, from := range t.moves {
		if selected[to] != selected[from] {
			return errors.New("重命名需要同时恢复新旧路径")
		}
	}
	finish, err := publishProjectFiles(root, changes)
	if err != nil {
		return err
	}
	for _, p := range paths {
		delete(t.files, p)
	}
	return finish(nil)
}

type projectFileChange struct {
	path                 string
	current, replacement fileVersion
}

// Both undo and task updates publish a preflighted set of files. Keep backups
// until the caller confirms that its accompanying transaction committed.
func publishProjectFiles(root *os.Root, changes []projectFileChange) (func(error) error, error) {
	backups := map[string]string{}
	created := map[string]fileVersion{}
	finish := func(cause error) error {
		if cause == nil {
			for _, backup := range backups {
				_ = root.Remove(backup)
			}
			return nil
		}
		for p, v := range created {
			if cur, e := readProjectFile(root, p, projectTextLimit); e == nil && cur.same(v) {
				_ = root.Remove(p)
			}
		}
		for p, backup := range backups {
			if err := root.Link(backup, p); err != nil {
				cause = fmt.Errorf("%w，原文件备份保留在 %s", cause, backup)
				continue
			}
			_ = root.Remove(backup)
		}
		return cause
	}
	for _, change := range changes {
		path := change.path
		if !change.current.exists {
			continue
		}
		backup := filepath.Join(filepath.Dir(path), ".codepaw-"+rand.Text()+".bak")
		if err := root.Rename(path, backup); err != nil {
			return nil, finish(err)
		}
		backups[path] = backup
		if actual, err := readProjectFile(root, backup, projectTextLimit); err != nil || !actual.same(change.current) {
			return nil, finish(errors.New("文件已被后续修改，请重新核对"))
		}
	}
	for _, change := range changes {
		path, v := change.path, change.replacement
		if !v.exists {
			continue
		}
		tmp := filepath.Join(filepath.Dir(path), ".codepaw-"+rand.Text()+".tmp")
		f, err := root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, v.mode)
		if err != nil {
			return nil, finish(err)
		}
		defer root.Remove(tmp)
		_, err = f.Write(v.data)
		closeErr := f.Close()
		if err != nil {
			return nil, finish(err)
		}
		if closeErr != nil {
			return nil, finish(closeErr)
		}
		if err = root.Link(tmp, path); err != nil {
			return nil, finish(err)
		}
		created[path] = v
	}
	return finish, nil
}
