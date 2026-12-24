package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// Recovery is read once at startup. Typing must not refresh every window's
// task/resource snapshot or broadcast unsent text to other windows.
const recoverySchema = `
CREATE TABLE IF NOT EXISTS session_recovery(
	id INTEGER PRIMARY KEY CHECK(id=1),
	body TEXT NOT NULL CHECK(json_valid(body))
);`

const defaultsKey = "codepaw.sessionDefaults.v1"

// Only these WebView settings may be written through the profile API. In
// particular, permissions, queue state and scheduler settings have their own APIs.
func validateProfile(key, raw string) error {
	var object bool
	switch {
	case key == defaultsKey, key == "codepaw.projectGroups.v1", key == "codepaw.threadMarks.v1":
		object = true
	case key == "codepaw.recentResources":
	case strings.HasPrefix(key, "codepaw.commands.v1:") && len(key) > len("codepaw.commands.v1:"):
	default:
		return errors.New("未知的设置项")
	}
	value := strings.TrimSpace(raw)
	if !json.Valid([]byte(value)) || (object && value[0] != '{') || (!object && value[0] != '[') {
		return fmt.Errorf("设置项 %s 的内容无效", key)
	}
	return nil
}

func restoreEnabled(tx *sql.Tx) (bool, error) {
	var enabled bool
	err := tx.QueryRow(`SELECT COALESCE((SELECT json_extract(value,'$.restoreSessions')
		FROM state WHERE key=?),1) != 0`, defaultsKey).Scan(&enabled)
	return enabled, err
}

// Legacy attachments have already been staged and verified via PutDraftFiles.
// Atomically publish all settings, the recovery record and the cutover flag.
func (b *Board) ImportProfile(entries map[string]string, recovery string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		var imported bool
		if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM state WHERE key='profileImported')").Scan(&imported); err != nil || imported {
			return err
		}
		for key, raw := range entries {
			if err := validateProfile(key, raw); err != nil {
				return err
			}
			if _, err := tx.Exec("INSERT INTO state VALUES(?,?)", key, raw); err != nil {
				return err
			}
		}
		if recovery != "" {
			if err := saveRecovery(tx, recovery); err != nil {
				return err
			}
		}
		_, err := tx.Exec("INSERT INTO state VALUES('profileImported','1')")
		return err
	})
}

func (b *Board) SaveProfile(key, raw, previous string) error {
	if err := validateProfile(key, raw); err != nil {
		return err
	}
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		if previous == "" {
			if err := changed(tx.Exec("INSERT INTO state VALUES(?,?) ON CONFLICT DO NOTHING", key, raw)); err != nil {
				return err
			}
		} else if err := changed(tx.Exec("UPDATE state SET value=? WHERE key=? AND value=?", raw, key, previous)); err != nil {
			return err
		}
		if key == defaultsKey {
			enabled, err := restoreEnabled(tx)
			if err != nil {
				return err
			}
			if !enabled {
				_, err = tx.Exec("DELETE FROM session_recovery")
				return err
			}
		}
		return nil
	})
}

type recoveryDraft struct {
	Text    *string
	FilesID string
	Files   []json.RawMessage
}

func saveRecovery(tx *sql.Tx, raw string) error {
	enabled, err := restoreEnabled(tx)
	if err != nil || !enabled {
		return err // Ignore in-flight writes from a window that has not seen the preference yet.
	}
	var data struct {
		Initial recoveryDraft
		Panes   []struct {
			Draft recoveryDraft
			Queue []recoveryDraft
		}
	}
	if json.Unmarshal([]byte(raw), &data) != nil || data.Panes == nil {
		return errors.New("会话恢复记录无效")
	}
	check := func(d recoveryDraft) error {
		if d.Text == nil || len(d.Files) > 0 {
			return errors.New("草稿内容无效或附件未单独保存")
		}
		if d.FilesID != "" {
			var exists bool
			if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM todo_files WHERE id=?)", d.FilesID).Scan(&exists); err != nil {
				return err
			}
			if !exists {
				return errors.New("缺少草稿附件索引")
			}
		}
		return nil
	}
	if err := check(data.Initial); err != nil {
		return err
	}
	for _, pane := range data.Panes {
		if err := check(pane.Draft); err != nil {
			return err
		}
		for _, draft := range pane.Queue {
			if err := check(draft); err != nil {
				return err
			}
		}
	}
	_, err = tx.Exec("INSERT OR REPLACE INTO session_recovery VALUES(1,?)", raw)
	return err
}

func (b *Board) SaveRecovery(raw string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = saveRecovery(tx, raw); err != nil {
		return err
	}
	return tx.Commit()
}

func (b *Board) SessionRecovery() (string, error) {
	s, err := b.library()
	if err != nil {
		return "", err
	}
	var raw string
	err = s.db.QueryRow("SELECT body FROM session_recovery WHERE id=1").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return raw, err
}
