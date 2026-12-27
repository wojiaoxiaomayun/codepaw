package main

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const todoSchema = `
CREATE TABLE todos(id TEXT PRIMARY KEY,revision TEXT NOT NULL,body TEXT NOT NULL CHECK(json_valid(body)));
CREATE TABLE todo_runs(todo TEXT NOT NULL REFERENCES todos ON DELETE CASCADE, run TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(todo,run));
CREATE TABLE todo_files(id TEXT PRIMARY KEY, digest TEXT NOT NULL);
CREATE TABLE execution_slots(slot INTEGER PRIMARY KEY, directory TEXT UNIQUE, thread TEXT UNIQUE, owner TEXT UNIQUE);
`

func init() { snapshotQueries["todos"] = "SELECT body FROM todos ORDER BY rowid" }

type storedTodo struct {
	ID, Revision, Title, RoleID string
	ResourceIDs                 []string
	Files                       *struct {
		ID    string
		Names []string
	}
	Run json.RawMessage
}

func (s *workspaceStore) bundlePath(digest string) string {
	return filepath.Join(s.dir, "attachments", fmt.Sprintf("%x.json", sha256.Sum256([]byte(digest))))
}

func bundleDigest(raw string) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(raw)))
}

func (b *Board) PutTodoFiles(id, raw string) error {
	return b.putFiles(id, raw, bundleDigest(raw))
}

// Unsent drafts have no permanent ID. Key their immutable bundles by content
// so an import retry or removing and reattaching a file reuses the same row.
func (b *Board) PutDraftFiles(raw string) (string, error) {
	digest := bundleDigest(raw)
	id := "draft:" + digest
	return id, b.putFiles(id, raw, digest)
}

func (b *Board) putFiles(id, raw, digest string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	var files []struct {
		Name, Kind string
		Data       *string
	}
	if id == "" || json.Unmarshal([]byte(raw), &files) != nil || len(files) == 0 {
		return errors.New("无效的附件")
	}
	for _, f := range files {
		if f.Kind != "thread" && f.Data == nil {
			return errors.New("附件缺少内容：" + f.Name)
		}
	}
	dest := s.bundlePath(digest)
	dir := filepath.Dir(dest)
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	if _, err = os.Stat(dest); os.IsNotExist(err) {
		f, err := os.CreateTemp(dir, "import-*")
		if err != nil {
			return err
		}
		defer os.Remove(f.Name())
		_, err = f.WriteString(raw)
		if e := f.Close(); err == nil {
			err = e
		}
		if err != nil {
			return err
		}
		if err = os.Rename(f.Name(), dest); err != nil {
			if _, e := os.Stat(dest); e != nil {
				return err
			}
		}
	}
	if _, err = readBundle(s, digest); err != nil {
		return err
	}
	// Idempotent staging. A retry must never replace a different bundle.
	return changed(s.db.Exec("INSERT INTO todo_files VALUES(?,?) ON CONFLICT(id) DO UPDATE SET digest=excluded.digest WHERE digest=excluded.digest", id, digest))
}
func readBundle(s *workspaceStore, digest string) (string, error) {
	raw, err := os.ReadFile(s.bundlePath(digest))
	if err != nil || fmt.Sprintf("%x", sha256.Sum256(raw)) != digest {
		return "", errors.New("附件缺失或校验失败")
	}
	return string(raw), nil
}
func (b *Board) TodoFiles(id string) (string, error) {
	s, err := b.library()
	if err != nil {
		return "", err
	}
	var digest string
	if err = s.db.QueryRow("SELECT digest FROM todo_files WHERE id=?", id).Scan(&digest); err != nil {
		return "", errors.New("未找到附件索引")
	}
	return readBundle(s, digest)
}

func saveTodoRow(tx *sql.Tx, raw, previous string, create bool) error {
	var t storedTodo
	if json.Unmarshal([]byte(raw), &t) != nil || t.ID == "" || (strings.TrimSpace(t.Title) == "" && t.Files == nil) {
		return errors.New("待办内容不完整")
	}
	if t.RoleID != "" {
		var exists int
		if tx.QueryRow("SELECT 1 FROM roles WHERE id=?", t.RoleID).Scan(&exists) != nil {
			return errors.New("待办执行角色已失效，请重新选择")
		}
	}
	if t.Files != nil {
		var count int
		if err := tx.QueryRow("SELECT count(*) FROM todo_files WHERE id=?", t.Files.ID).Scan(&count); err != nil || count != 1 {
			return fmt.Errorf("待办 %s 缺少附件", t.ID)
		}
	}
	for _, id := range t.ResourceIDs {
		var kind string
		if tx.QueryRow("SELECT body->>'kind' FROM resources WHERE id=?", id).Scan(&kind) != nil || kind == "分组" {
			return errors.New("待办引用的资源已失效，请重新选择")
		}
	}
	var err error
	if create {
		err = changed(tx.Exec("INSERT INTO todos VALUES(?,?,?) ON CONFLICT DO NOTHING", t.ID, t.Revision, raw))
	} else {
		err = changed(tx.Exec("UPDATE todos SET revision=?,body=? WHERE id=? AND revision=?", t.Revision, raw, t.ID, previous))
	}
	if err != nil {
		return err
	}
	if len(t.Run) > 0 {
		var run struct{ Key, ID string }
		if json.Unmarshal(t.Run, &run) != nil {
			return errors.New("无效的运行记录")
		}
		if run.ID == "" {
			run.ID = run.Key
		}
		_, err = tx.Exec("INSERT INTO todo_runs VALUES(?,?,?) ON CONFLICT(todo,run) DO UPDATE SET body=excluded.body", t.ID, run.ID, string(t.Run))
	}
	return err
}

// Import on the first successful launch only. The old profile remains intact.
// Attachments are staged individually before this all-or-nothing cutover.
func (b *Board) ImportTodos(entries []string, limit int) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRow("SELECT count(*) FROM state WHERE key='todosImported'").Scan(&n); err != nil || n != 0 {
			return err
		}
		for _, raw := range entries {
			if err := saveTodoRow(tx, raw, "", true); err != nil {
				return err
			}
		}
		if err := tx.QueryRow("SELECT count(*) FROM todos").Scan(&n); err != nil {
			return err
		}
		if n != len(entries) {
			return errors.New("待办导入数量不一致")
		}
		if limit < 1 || limit > 8 {
			limit = 3
		}
		_, err := tx.Exec("INSERT INTO state VALUES('todosImported','1'),('concurrency',?),('queuePaused','1')", strconv.Itoa(limit))
		return err
	})
}
func (b *Board) SaveTodo(raw, previous string, create bool) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error { return saveTodoRow(tx, raw, previous, create) })
}
func (b *Board) DeleteTodo(id, revision string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		return changed(tx.Exec("DELETE FROM todos WHERE id=? AND revision=?", id, revision))
	})
}

func (b *Board) SetQueueOption(key string, value int) error {
	if !(key == "concurrency" && value >= 1 && value <= 8 || key == "queuePaused" && (value == 0 || value == 1)) {
		return errors.New("无效的队列设置")
	}
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		return changed(tx.Exec("UPDATE state SET value=? WHERE key=?", strconv.Itoa(value), key))
	})
}

// The browser lock is held for the entire execution, including approvals. Only
// its holder may replace a stale SQLite reservation for the same slot.
func (b *Board) ReserveSlot(slot int, cwd, thread, owner string) (bool, error) {
	s, err := b.library()
	if err != nil {
		return false, err
	}
	if real, err := filepath.EvalSymlinks(cwd); err == nil {
		cwd = real
	}
	tx, err := s.db.Begin()
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var limit int
	if err = tx.QueryRow("SELECT value FROM state WHERE key='concurrency'").Scan(&limit); err != nil {
		return false, err
	}
	if slot < 0 || slot >= limit {
		return false, nil
	}
	if _, err = tx.Exec("DELETE FROM execution_slots WHERE slot=?", slot); err != nil {
		return false, err
	}
	result, err := tx.Exec("INSERT OR IGNORE INTO execution_slots VALUES(?,?,NULLIF(?,''),?)", slot, strings.ToLower(filepath.Clean(cwd)), thread, owner)
	if err != nil {
		return false, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	return n == 1, tx.Commit()
}
func (b *Board) ClearFreeSlot(slot int) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	_, err = s.db.Exec("DELETE FROM execution_slots WHERE slot=?", slot)
	return err
}
func (b *Board) ReleaseSlot(owner string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	_, err = s.db.Exec("DELETE FROM execution_slots WHERE owner=?", owner)
	return err
}
