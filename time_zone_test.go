package main

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWorkspaceTimeZone(t *testing.T) {
	dir := t.TempDir()
	b, other := testBoard(t, dir), testBoard(t, dir)
	mustOK(t, b.SetTimeZone("UTC", ""))
	for _, invalid := range []string{"", "Local", "nowhere/unknown"} {
		if err := b.SetTimeZone(invalid, "UTC"); err == nil {
			t.Fatalf("accepted %q", invalid)
		}
	}
	day := time.Now().UTC().AddDate(0, 0, 3)
	get := func(id string) taskDefinition {
		t.Helper()
		task, err := getTask(other.store.db, id)
		mustOK(t, err)
		return task
	}
	create := func(id string, plan schedule) taskDefinition {
		t.Helper()
		task := testTask(t, b)
		task.ID, task.Name, task.Plan, task.History = id, id, plan, "yesterday"
		mustOK(t, b.SaveTask(task, "整理文件", ""))
		return get(id)
	}
	daily := create("daily", schedule{Kind: "daily", Time: "09:15"})
	once := create("once", schedule{Kind: "once", Date: day.Format("2006-01-02"), Time: "23:00"})
	every := create("interval", schedule{Kind: "interval", Minutes: 43})
	paused := create("paused", schedule{Kind: "weekly", Days: []int{1}, Time: "10:30", Paused: true})
	frozen := once.Plan
	frozen.Paused = true
	create("frozen", frozen)
	before, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	const target = "Asia/Tokyo"
	mustOK(t, b.SetTimeZone(target, "UTC"))
	mustOK(t, other.SetTimeZone("Asia/Shanghai", "")) // another window finishing startup
	if !errors.Is(other.SetTimeZone("Europe/Paris", "UTC"), errConflict) {
		t.Fatal("stale change overwrote newer setting")
	}
	after, err := other.WorkspaceChanges(before.Version)
	mustOK(t, err)
	if after.State["timeZone"] != target {
		t.Fatal(after.State)
	}
	loc, err := time.LoadLocation(target)
	mustOK(t, err)
	today := get(daily.ID)
	if today.Next == daily.Next || time.UnixMilli(today.Next).In(loc).Format("15:04") != "09:15" {
		t.Fatal(today)
	}
	preview, err := other.SchedulePreview(today.Plan)
	mustOK(t, err)
	if len(preview) != 3 || preview[0] != today.Next {
		t.Fatal(preview)
	}
	converted := get(once.ID)
	if converted.Next != once.Next || converted.Plan.Time != "08:00" || converted.Plan.Date != day.AddDate(0, 0, 1).Format("2006-01-02") {
		t.Fatal(converted)
	}
	if get(every.ID).Next != every.Next || get(paused.ID).Next != 0 {
		t.Fatal("interval or paused task was rescheduled")
	}
	for _, id := range []string{"paused", "frozen"} {
		task := get(id)
		if task.Next != 0 || !task.Plan.Paused {
			t.Fatal(task)
		}
		mustOK(t, other.ManageTask(id, task.Revision, "resume"))
	}
	if get("frozen").Next != once.Next || time.UnixMilli(get("paused").Next).In(loc).Format("Mon 15:04") != "Mon 10:30" {
		t.Fatal("resume used the wrong time zone")
	}
	id, err := other.QueueTask(today.ID, "")
	mustOK(t, err)
	c, err := b.ClaimTask(t.Context(), id, today.Revision)
	mustOK(t, err)
	stamp := time.UnixMilli(c.Run.Start).In(loc)
	if c.Zone != target || !strings.HasPrefix(c.Run.Output, filepath.Join("outputs", stamp.Format("2006-01-02"), stamp.Format("150405"))) ||
		c.Run.Until != 0 || c.Run.From != 0 {
		t.Fatal(c)
	}
	mustOK(t, b.SetTimeZone("UTC", target))
	original, err := getRun(other.store.db, id)
	mustOK(t, err)
	if original.Start != c.Run.Start || original.From != c.Run.From || original.Until != c.Run.Until || original.Output != c.Run.Output {
		t.Fatal("time zone change rewrote a run")
	}
}

func TestLegacyTaskZones(t *testing.T) {
	dir := t.TempDir()
	b := testBoard(t, dir)
	for _, name := range []string{"UTC", "Asia/Shanghai"} {
		task := testTask(t, b)
		task.ID = strings.ReplaceAll(name, "/", "-")
		task.Name = task.ID
		task.Plan, task.History = schedule{Kind: "daily", Time: "08:30"}, "yesterday"
		mustOK(t, b.SaveTask(task, "整理文件", ""))
		// Emulate the previous task editor, with one overdue and one future trigger.
		next := int64(86400001)
		if name != "UTC" {
			next = time.Now().UTC().AddDate(0, 0, 1).Truncate(24 * time.Hour).Add(30 * time.Minute).UnixMilli()
		}
		_, err := b.store.db.Exec(`UPDATE tasks SET next=?, body=json_set(body,'$.zone',?,'$.plan.zone',?,'$.next',?) WHERE id=?`, next, name, name, next, task.ID)
		mustOK(t, err)
	}
	_, err := b.store.db.Exec("DELETE FROM state WHERE key='timeZone'; PRAGMA user_version=4")
	mustOK(t, err)
	b.closeStore()
	b = testBoard(t, dir)
	backups, err := filepath.Glob(filepath.Join(dir, "backups", "*.db"))
	mustOK(t, err)
	if len(backups) != 1 {
		t.Fatal("missing pre-upgrade backup")
	}
	mustOK(t, b.SetTimeZone("UTC", ""))
	snap, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	for _, raw := range snap.Records["tasks"] {
		var task taskDefinition
		mustOK(t, json.Unmarshal(raw, &task))
		if strings.Contains(string(raw), `"zone"`) {
			t.Fatal(string(raw))
		}
		if task.ID == "UTC" && task.Next != 86400001 {
			t.Fatal("lost an overdue trigger")
		}
		if task.ID != "UTC" && time.UnixMilli(task.Next).UTC().Format("15:04") != "08:30" {
			t.Fatal(task)
		}
	}
	mustOK(t, b.store.tick(86470000, false))
	snap, err = b.WorkspaceChanges(0)
	mustOK(t, err)
	if len(snap.Records["runs"]) != 1 {
		t.Fatal("expected one missed run")
	}
	var skipped taskRun
	mustOK(t, json.Unmarshal(snap.Records["runs"][0], &skipped))
	mustOK(t, b.SetTimeZone("Asia/Shanghai", "UTC"))
	retry, err := b.QueueTask("UTC", skipped.ID)
	mustOK(t, err)
	run, err := getRun(b.store.db, retry)
	mustOK(t, err)
	if run.From != 0 || run.Until != 0 {
		t.Fatal(run)
	}
}

func TestParameterAcrossClockChanges(t *testing.T) {
	loc, err := time.LoadLocation("America/New_York")
	mustOK(t, err)
	for date, hours := range map[string]int64{"2026-03-09": 23, "2026-11-02": 25} {
		day, err := time.ParseInLocation("2006-01-02", date, loc)
		mustOK(t, err)
		v, err := (parameter{Kind: "date", Preset: "yesterday"}).initial(day.Add(5 * time.Hour))
		mustOK(t, err)
		from, err := time.ParseInLocation(time.DateOnly, v, loc)
		mustOK(t, err)
		if day.Sub(from) != time.Duration(hours)*time.Hour {
			t.Fatalf("invalid local day before %s: %s", date, v)
		}
	}
}
