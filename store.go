package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

type workspaceStore struct {
	locationFile   string
	moveNotice     string
	lease          *os.File
	moveMu         sync.Mutex
	picked         string
	scheduler      sync.Once
	schedulerError atomic.Value
	db             *sql.DB
	dir            string
	done           chan struct{}
}

// Each entry is applied once. The schema version moves in the same transaction
// as its DDL. Never remove an entry after a version has shipped.
var schema = []string{
	`CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
 INSERT INTO state VALUES ('version','1');`,
	todoSchema,
	resourceSchema,
	taskSchema,
	// Back up existing workspaces before replacing per-task zones. The first
	// WebView supplies the system IANA name before the scheduler starts.
	`INSERT OR IGNORE INTO state VALUES ('timeZone','');`,
	retireResourceSources,
	recoverySchema,
	roleSchema,
	`CREATE TABLE IF NOT EXISTS thread_roles(
 thread TEXT PRIMARY KEY, role TEXT NOT NULL REFERENCES roles, title TEXT NOT NULL
);`,
}

// Queries below are compiled into the application. No SQL or table name is
// supplied by the WebView. Large files and secrets stay out of snapshots.
var snapshotQueries = map[string]string{}

func sqliteDSN(file string) string {
	p := filepath.ToSlash(file)
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	u := url.URL{Scheme: "file", Path: p, RawQuery: "_pragma=busy_timeout(10000)&_pragma=foreign_keys(1)&_txlock=immediate"}
	return u.String()
}

func openStore(dir string) (*workspaceStore, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", sqliteDSN(filepath.Join(dir, "codepaw.db")))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &workspaceStore{db: db, dir: dir, done: make(chan struct{})}
	if err = s.upgrade(schema); err != nil {
		db.Close()
		return nil, err
	}
	if _, err = db.Exec("PRAGMA journal_mode=WAL"); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *workspaceStore) upgrade(versions []string) error {
	var current int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&current); err != nil {
		return err
	}
	if current > len(versions) {
		return errors.New("工作区数据库版本较新，请升级 CodePaw")
	}
	if current == len(versions) {
		return nil
	}
	if current > 0 {
		if _, err := s.backup(time.Local); err != nil {
			return fmt.Errorf("升级前备份失败: %w", err)
		}
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// A second process may have finished its migration while we were waiting.
	if err = tx.QueryRow("PRAGMA user_version").Scan(&current); err != nil {
		return err
	}
	if current > len(versions) {
		return errors.New("数据库版本已变化，请升级 CodePaw")
	}
	for i := current; i < len(versions); i++ {
		if _, err = tx.Exec(versions[i]); err != nil {
			return fmt.Errorf("升级工作区到 v%d: %w", i+1, err)
		}
	}
	if _, err = tx.Exec(fmt.Sprintf("PRAGMA user_version=%d", len(versions))); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *workspaceStore) backup(loc *time.Location) (string, error) {
	folder := filepath.Join(s.dir, "backups")
	if err := os.MkdirAll(folder, 0700); err != nil {
		return "", err
	}
	path := filepath.Join(folder, "codepaw-"+time.Now().In(loc).Format("20060102-150405")+"-"+uuid.NewString()[:8]+".db")
	if _, err := s.db.Exec("VACUUM INTO ?", path); err != nil {
		return "", err
	}
	return path, nil
}

func (b *Board) BackupWorkspace() (string, error) {
	s, err := b.library()
	if err != nil {
		return "", err
	}
	loc, err := workspaceLocation(s.db)
	if err != nil {
		return "", err
	}
	return s.backup(loc)
}

func (b *Board) library() (*workspaceStore, error) {
	b.storeMu.Lock()
	defer b.storeMu.Unlock()
	if b.store == nil {
		file, err := workspaceConfigFile()
		if err != nil {
			return nil, err
		}
		s, err := openConfiguredStore(file)
		if err != nil {
			return nil, fmt.Errorf("无法打开工作区数据库: %w", err)
		}
		b.store = s
	}
	return b.store, nil
}

func (b *Board) closeStore() {
	b.libraryJobs.Range(func(key, _ any) bool {
		b.ReleaseLibraryImport(key.(string))
		return true
	})
	b.rolePreviews.Range(func(key, _ any) bool {
		b.ReleaseRoleSkill(key.(string))
		return true
	})
	b.storeMu.Lock()
	defer b.storeMu.Unlock()
	if b.store != nil {
		close(b.store.done)
		b.store.db.Close()
		if b.store.lease != nil {
			b.store.lease.Close()
		}
		b.store = nil
	}
}

var errConflict = errors.New("记录已被其他窗口修改，请刷新后重试")

func changed(r sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := r.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return errConflict
	}
	return nil
}

func commitChange(tx *sql.Tx) error {
	if err := changed(tx.Exec("UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='version'")); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *workspaceStore) write(fn func(*sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = fn(tx); err != nil {
		return err
	}
	return commitChange(tx)
}

type workspaceSnapshot struct {
	MoveNotice     string                       `json:"moveNotice,omitempty"`
	TemporaryRoot  string                       `json:"temporaryRoot,omitempty"`
	SchedulerError string                       `json:"schedulerError,omitempty"`
	Version        int64                        `json:"version"`
	State          map[string]string            `json:"state,omitempty"`
	Records        map[string][]json.RawMessage `json:"records,omitempty"`
}

func snapshotRows(tx *sql.Tx, q string) ([]json.RawMessage, error) {
	rows, err := tx.Query(q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	data := []json.RawMessage{}
	for rows.Next() {
		var raw string
		if err = rows.Scan(&raw); err != nil {
			return nil, err
		}
		if !json.Valid([]byte(raw)) {
			return nil, errors.New("工作区记录已损坏")
		}
		data = append(data, json.RawMessage(raw))
	}
	return data, rows.Err()
}

// Each window tracks its last observed generation. Recheck after refocusing
// as broadcasts may be lost during sleep or across separate processes.
func (b *Board) WorkspaceChanges(after int64) (out workspaceSnapshot, err error) {
	s, err := b.library()
	if err != nil {
		return
	}
	out.SchedulerError, _ = s.schedulerError.Load().(string)
	if after == 0 {
		out.MoveNotice = s.moveNotice
	}
	if err = s.db.QueryRow("SELECT value FROM state WHERE key='version'").Scan(&out.Version); err != nil || after == out.Version {
		return
	}
	tx, err := s.db.Begin()
	if err != nil {
		return
	}
	defer tx.Rollback()
	if err = tx.QueryRow("SELECT value FROM state WHERE key='version'").Scan(&out.Version); err != nil {
		return
	}
	out.State = map[string]string{"codepawSkill": "enabled"}
	out.TemporaryRoot = s.temporaryRoot()
	rows, err := tx.Query("SELECT key,value FROM state")
	if err != nil {
		return
	}
	for rows.Next() {
		var k, v string
		if err = rows.Scan(&k, &v); err != nil {
			rows.Close()
			return
		}
		out.State[k] = v
	}
	if err = rows.Err(); err != nil {
		return
	}
	out.Records = map[string][]json.RawMessage{}
	for key, q := range snapshotQueries {
		out.Records[key], err = snapshotRows(tx, q)
		if err != nil {
			return
		}
	}
	return
}
