package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

func storedZone(q queryOne) (string, error) {
	var name string
	err := q.QueryRow("SELECT value FROM state WHERE key='timeZone'").Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return name, err
}

func workspaceLocation(q queryOne) (*time.Location, error) {
	name, err := storedZone(q)
	if err != nil {
		return nil, err
	}
	if name == "" {
		return time.Local, nil
	}
	return time.LoadLocation(name)
}

// The first window supplies the system's IANA name before the scheduler starts.
// Later changes replace the setting and rebase calendar triggers atomically.
func (b *Board) SetTimeZone(name, expected string) error {
	loc, err := time.LoadLocation(name)
	if err != nil || name == "" || name == "Local" {
		return errors.New("请选择有效的时区")
	}
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		old, err := storedZone(tx)
		if err != nil {
			return err
		}
		if old == name || (old != "" && expected == "") {
			return nil
		}
		if old != expected {
			return errConflict
		}

		if err := rebaseSchedules(tx, old, loc, time.Now().UnixMilli()); err != nil {
			return err
		}
		if old == "" {
			// Remove legacy copies, including on manual and paused tasks.
			if _, err = tx.Exec(`UPDATE tasks SET body=json_remove(body,'$.zone','$.plan.zone')
				WHERE json_type(body,'$.zone') IS NOT NULL OR json_type(body,'$.plan.zone') IS NOT NULL`); err != nil {
				return err
			}
		}
		_, err = tx.Exec("INSERT OR REPLACE INTO state VALUES('timeZone', ?)", name)
		return err
	})
}

func rebaseSchedules(tx *sql.Tx, old string, loc *time.Location, now int64) error {
	// Leave overdue triggers for tick to record. Fixed intervals keep their cadence.
	rows, err := snapshotRows(tx, `SELECT body FROM tasks WHERE archived=0 AND
		(next>0 OR json_extract(body,'$.plan.kind')='once')`)
	if err != nil {
		return err
	}
	for _, raw := range rows {
		var record struct {
			taskDefinition
			Zone string `json:"zone"` // Only present before the first upgrade.
		}
		if err := json.Unmarshal(raw, &record); err != nil {
			return err
		}
		previous := old
		if previous == "" {
			previous = record.Zone
		}
		if previous == loc.String() {
			continue
		}
		t := record.taskDefinition
		switch t.Plan.Kind {
		case "once":
			at := time.UnixMilli(t.Next)
			if t.Plan.Paused {
				// Paused plans have no next timestamp. Recover their original instant.
				prior, err := time.LoadLocation(previous)
				if err != nil || previous == "" {
					continue
				}
				at, err = time.ParseInLocation("2006-01-02 15:04", t.Plan.Date+" "+t.Plan.Time, prior)
				if err != nil {
					return err
				}
			}
			at = at.In(loc)
			t.Plan.Date, t.Plan.Time = at.Format("2006-01-02"), at.Format("15:04")
		case "daily", "weekly", "weekdays":
			if t.Next <= now {
				continue
			}
			t.Next, err = t.Plan.next(now, loc)
			if err != nil {
				return err
			}
		default:
			continue
		}
		if err := updateTask(tx, t); err != nil {
			return err
		}
	}
	return nil
}
