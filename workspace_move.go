package main

import (
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

var workspaceFolders = []string{"Skills", "attachments", "Tasks", "TemporarySessions", "backups"}

// Use an empty folder directly. For a drive or a nonempty parent, show a
// dedicated child in the preview before creating anything.
func workspaceDestination(current, picked string) (string, error) {
	dir, err := filepath.EvalSymlinks(picked)
	if err != nil {
		return "", err
	}
	if strings.EqualFold(filepath.Clean(current), dir) {
		return "", errors.New("已在使用此工作目录")
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", err
	}
	if len(entries) > 0 || filepath.Dir(dir) == dir {
		if _, err := os.Lstat(filepath.Join(dir, "codepaw.db")); err == nil {
			return "", errors.New("此目录已有工作区数据库，请选择空目录")
		}
		dir = filepath.Join(dir, displayName)
	}
	if err = checkWorkspaceTarget(current, dir); err != nil {
		return "", err
	}
	return dir, nil
}

func overlappingWorkspaces(a, b string) bool {
	for _, pair := range [][2]string{{a, b}, {b, a}} {
		if rel, err := filepath.Rel(pair[0], pair[1]); err == nil && filepath.IsLocal(rel) {
			return true
		}
	}
	return false
}

func checkWorkspaceTarget(current, dest string) error {
	if !filepath.IsAbs(dest) || filepath.Clean(dest) != dest || filepath.Dir(dest) == dest {
		return errors.New("工作目录路径无效")
	}
	parent, err := filepath.EvalSymlinks(filepath.Dir(dest))
	if err != nil {
		return err
	}
	if !workspacePathUnchanged(filepath.Dir(dest), parent) {
		return errors.New("目标目录位置已改变，请重新选择")
	}
	src, err := filepath.EvalSymlinks(current)
	if err != nil {
		return err
	}
	// A new child has no short name yet. For an existing directory, expand
	// the final component as well before checking it against the source.
	target := filepath.Join(parent, filepath.Base(dest))
	st, err := os.Lstat(dest)
	if err == nil {
		if !st.IsDir() {
			return errors.New("目标位置必须是普通文件夹")
		}
		target, err = filepath.EvalSymlinks(dest)
		if err != nil {
			return err
		}
		if !workspacePathUnchanged(dest, target) {
			return errors.New("目标目录位置已改变，请重新选择")
		}
	} else if !os.IsNotExist(err) {
		return err
	}
	if overlappingWorkspaces(src, target) {
		return errors.New("新旧工作目录不能相同或互相包含")
	}
	if st == nil {
		return nil
	}
	entries, err := os.ReadDir(dest)
	if err != nil {
		return err
	}
	if len(entries) > 0 {
		return fmt.Errorf("目录已有内容，请改选空文件夹 · %s", dest)
	}
	return nil
}

func migrateWorkspace(current, dest string) error {
	if err := checkWorkspaceTarget(current, dest); err != nil {
		return err
	}
	original := filepath.Join(current, "codepaw.db")
	if fi, err := os.Lstat(original); err != nil || !fi.Mode().IsRegular() {
		return fmt.Errorf("找不到原数据库 · %s", original)
	}
	if err := os.Mkdir(dest, 0700); err != nil && !os.IsExist(err) {
		return err
	}
	stage, err := os.MkdirTemp(dest, ".migrating-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)

	// VACUUM INTO includes committed WAL data without copying transient locks.
	db, err := sql.Open("sqlite", sqliteDSN(original))
	if err != nil {
		return err
	}
	_, err = db.Exec("VACUUM INTO ?", filepath.Join(stage, "codepaw.db"))
	if err = errors.Join(err, db.Close()); err != nil {
		return err
	}
	for _, name := range workspaceFolders {
		src := filepath.Join(current, name)
		fi, e := os.Lstat(src)
		if os.IsNotExist(e) {
			continue
		}
		if e != nil {
			return e
		}
		if !fi.IsDir() {
			return fmt.Errorf("数据目录不是普通文件夹 · %s", src)
		}
		root, e := os.OpenRoot(src)
		if e != nil {
			return e
		}
		// Do not follow links into a project or another volume.
		e = os.CopyFS(filepath.Join(stage, name), struct{ fs.FS }{root.FS()})
		root.Close()
		if e != nil {
			return fmt.Errorf("复制 %s 失败 · %w", name, e)
		}
	}
	if err = stageWebView(current, stage); err != nil {
		return err
	}
	if err = prepareWorkspaceCopy(stage, current, dest); err != nil {
		return err
	}

	// Publish only into unused names. The original database remains authoritative
	// until every copied file has been published and the pointer is replaced.
	entries, err := os.ReadDir(stage)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		target := filepath.Join(dest, entry.Name())
		if err = publishWorkspaceEntry(filepath.Join(stage, entry.Name()), target); err != nil {
			return err
		}
	}
	return nil
}

// Windows scanners and directory watchers may briefly hold a new file
// or directory open without delete sharing. Recheck the target on every try.
func publishWorkspaceEntry(src, target string) error {
	deadline := time.Now().Add(2 * time.Second)
	for {
		if _, err := os.Lstat(target); !os.IsNotExist(err) {
			return fmt.Errorf("目标已有文件 · %s", target)
		}
		err := os.Rename(src, target)
		if err == nil || runtime.GOOS != "windows" || time.Now().After(deadline) ||
			!(workspaceFileBusy(err) || errors.Is(err, os.ErrPermission)) {
			return err
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func prepareWorkspaceCopy(stage, current, dest string) error {
	s, err := openStore(stage)
	if err != nil {
		return err
	}
	err = s.write(func(tx *sql.Tx) error {
		return rebaseWorkspace(tx, current, dest)
	})
	if err == nil {
		var check string
		err = s.db.QueryRow("PRAGMA quick_check").Scan(&check)
		if err == nil && check != "ok" {
			err = errors.New("迁移后的数据库校验失败")
		}
	}
	return errors.Join(err, s.db.Close())
}

// Only rewrite structural path fields beneath directories we actually copy.
// Prompts, task instructions, arbitrary custom fields and external projects
// may contain the very same text and must remain untouched.
func rebaseWorkspace(tx *sql.Tx, current, dest string) error {
	// Task workspaces are resolved on save, while other managed paths may
	// still start with the configured directory's Windows 8.3 name.
	resolved, err := filepath.EvalSymlinks(current)
	if err != nil {
		return err
	}
	roots := []string{current}
	if resolved != current {
		roots = append(roots, resolved)
	}
	mapped := func(path string) string {
		if !filepath.IsAbs(path) {
			return path
		}
		for _, root := range roots {
			for _, name := range workspaceFolders {
				rel, err := filepath.Rel(filepath.Join(root, name), path)
				if err == nil && filepath.IsLocal(rel) {
					return filepath.Join(dest, name, rel)
				}
			}
		}
		return path
	}
	type update struct {
		table       string
		id          int64
		field, path string
	}
	var changes []update
	// The table names below are fixed by the schema, never supplied by a caller.
	for _, item := range []struct{ table, query string }{
		{"resources", "SELECT rowid,'$.skill.dir',body->>'$.skill.dir' FROM resources WHERE body->>'kind'='Skill'"},
		{"tasks", "SELECT rowid,'$.workspace',body->>'workspace' FROM tasks"},
		{"task_runs", "SELECT rowid,'$.workspace',body->>'workspace' FROM task_runs"},
		{"todos", "SELECT rowid,'$.cwd',body->>'cwd' FROM todos"},
		{"session_recovery", "SELECT s.rowid,'$.panes['||p.key||'].cwd',p.value->>'cwd' FROM session_recovery s,json_each(s.body,'$.panes') p"},
		{"session_recovery", "SELECT rowid,'$.project',body->>'project' FROM session_recovery"},
	} {
		rows, err := tx.Query(item.query)
		if err != nil {
			return err
		}
		for rows.Next() {
			var id int64
			var field string
			var path sql.NullString
			if err = rows.Scan(&id, &field, &path); err != nil {
				rows.Close()
				return err
			}
			if next := mapped(path.String); next != path.String {
				changes = append(changes, update{item.table, id, field, next})
			}
		}
		if err = rows.Err(); err != nil {
			return err
		}
	}
	for _, c := range changes {
		if c.table == "tasks" {
			if _, err := tx.Exec("UPDATE tasks SET workspace=? WHERE rowid=?", strings.ToLower(c.path), c.id); err != nil {
				return err
			}
		}
		if _, err := tx.Exec("UPDATE "+c.table+" SET body=json_set(body,?,?) WHERE rowid=?", c.field, c.path, c.id); err != nil {
			return err
		}
	}
	var root string
	if err := tx.QueryRow("SELECT value FROM state WHERE key='taskRoot'").Scan(&root); err != nil && err != sql.ErrNoRows {
		return err
	}
	if next := mapped(root); next != root {
		_, err := tx.Exec("UPDATE state SET value=? WHERE key='taskRoot'", next)
		return err
	}
	return nil
}
