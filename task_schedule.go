package main

import (
	"database/sql"
	"errors"
	"fmt"
	"time"
	_ "time/tzdata"

	"github.com/google/uuid"
)

type schedule struct {
	Kind    string `json:"kind"`
	Time    string `json:"time"`
	Date    string `json:"date"`
	Minutes int    `json:"minutes"`
	Days    []int  `json:"days"`
	Paused  bool   `json:"paused"`
}

// Return the first occurrence strictly after the anchor. Calendar schedules
// follow local wall time; intervals keep their original cadence after sleep.
func (p schedule) next(anchor int64, loc *time.Location) (int64, error) {
	if p.Kind == "" {
		return 0, nil
	}
	start := time.UnixMilli(anchor).In(loc)
	if p.Kind == "interval" {
		if p.Minutes < 1 || p.Minutes > 525600 {
			return 0, errors.New("间隔应在 1 到 525600 分钟之间")
		}
		return start.Add(time.Duration(p.Minutes) * time.Minute).UnixMilli(), nil
	}
	if p.Kind == "once" {
		at, err := time.ParseInLocation("2006-01-02 15:04", p.Date+" "+p.Time, loc)
		if err != nil || at.Format("2006-01-02 15:04") != p.Date+" "+p.Time {
			return 0, errors.New("指定的执行时间无效")
		}
		if !at.After(start) {
			return 0, nil
		}
		return at.UnixMilli(), nil
	}
	clock, err := time.Parse("15:04", p.Time)
	if err != nil {
		return 0, errors.New("请设置执行时间")
	}
	for offset := 0; offset <= 14; offset++ {
		day := start.AddDate(0, 0, offset)
		t := time.Date(day.Year(), day.Month(), day.Day(), clock.Hour(), clock.Minute(), 0, 0, loc)
		if !t.After(start) || t.Hour() != clock.Hour() || t.Minute() != clock.Minute() {
			continue
		}
		switch p.Kind {
		case "daily":
			return t.UnixMilli(), nil
		case "weekdays":
			if t.Weekday() != time.Saturday && t.Weekday() != time.Sunday {
				return t.UnixMilli(), nil
			}
		case "weekly":
			for _, d := range p.Days {
				if d == int(t.Weekday()) {
					return t.UnixMilli(), nil
				}
			}
		default:
			return 0, errors.New("未知定时规则")
		}
	}
	return 0, errors.New("请至少选择一天")
}
func (b *Board) SchedulePreview(p schedule) ([]int64, error) {
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	loc, err := workspaceLocation(s.db)
	if err != nil {
		return nil, err
	}
	a := time.Now().UnixMilli()
	out := []int64{}
	for range 3 {
		n, err := p.next(a, loc)
		if err != nil {
			return nil, err
		}
		if n == 0 {
			break
		}
		out = append(out, n)
		a = n
	}
	return out, nil
}
func (b *Board) StartScheduler() error {
	s, err := b.library()
	if err != nil {
		return err
	}
	s.scheduler.Do(func() {
		go func() {
			ticker := time.NewTicker(5 * time.Second)
			defer ticker.Stop()
			for {
				// A failed tick leaves the due row intact for the next attempt.
				if err := s.tick(time.Now().UnixMilli(), b.current() != nil); err != nil {
					s.schedulerError.Store(err.Error())
				} else {
					s.schedulerError.Store("")
				}
				select {
				case <-s.done:
					return
				case <-ticker.C:
				}
			}
		}()
	})
	return nil
}

func (s *workspaceStore) tick(now int64, online bool) error {
	var id string
	for {
		err := s.db.QueryRow("SELECT id FROM tasks WHERE archived=0 AND next>0 AND next<=? ORDER BY next LIMIT 1", now).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		err = s.write(func(tx *sql.Tx) error {
			task, err := getTask(tx, id)
			if err != nil {
				return err
			}
			if task.Next == 0 || task.Next > now {
				return nil
			}
			loc, err := workspaceLocation(tx)
			if err != nil {
				return err
			}
			at := task.Next
			next, err := task.Plan.next(at, loc)
			if err != nil {
				return err
			}
			count := 1
			last := at
			if next != 0 && next <= now && task.Plan.Kind == "interval" {
				gap := next - at
				count += int((now - at) / gap)
				last = at + int64(count-1)*gap
				next = last + gap
			}
			for next != 0 && next <= now {
				last = next
				next, err = task.Plan.next(last, loc)
				if err != nil {
					return err
				}
				count++
			}
			if e := checkTaskRole(tx, task); e != nil {
				task.Next = 0
				task.Plan.Paused = true
				if err = updateTask(tx, task); err != nil {
					return err
				}
				run := newRun(task, "scheduled", now)
				run.Planned, run.Status, run.Error, run.End = at, "failed", e.Error(), now
				return insertRun(tx, run)
			}
			if next == 0 {
				task.Plan = schedule{}
			}
			task.Next = next
			if err = updateTask(tx, task); err != nil {
				return err
			}
			run := newRun(task, "scheduled", now)
			run.Planned = at
			switch {
			case count > 1 || now-at >= 60000 || !online:
				run.Status = "skipped"
				run.Error = fmt.Sprintf("错过 %d 次计划，可按原时间补跑", count)
				run.LastMissed = last
				run.Missed = count
			case busyTask(tx, id):
				run.Status = "skipped"
				run.Error = "上次执行尚未结束"
			}
			binding, e := bindParameters(tx, task, nil, time.UnixMilli(at).In(loc), true)
			if e != nil {
				run.Status = "failed"
				run.Error = e.Error()
			} else {
				run.Values = binding.values
				run.Labels = binding.labels
			}
			return insertRun(tx, run)
		})
		if err != nil {
			return err
		}
	}
}
func newRun(t taskDefinition, source string, now int64) taskRun {
	return taskRun{ID: uuid.NewString(), TaskID: t.ID, Workspace: t.Workspace, Configured: t.runConfig(), Created: now, Source: source, Status: "queued", Level: "unknown", Files: []taskFile{}}
}

func (b *Board) QueueTask(id, retry string) (string, error) {
	return b.queueTask(id, retry, "", nil)
}

func (b *Board) QueueTaskWithParams(id, revision string, values paramValues) (string, error) {
	if revision == "" {
		return "", errConflict
	}
	return b.queueTask(id, "", revision, values)
}

func (b *Board) QueueReviewedTask(id, revision string) (string, error) {
	if revision == "" {
		return "", errConflict
	}
	return b.queueTask(id, "", revision, nil)
}

func (b *Board) QueueReviewedRetry(id, revision, retry string) (string, error) {
	if revision == "" || retry == "" {
		return "", errConflict
	}
	return b.queueTask(id, retry, revision, nil)
}

func (b *Board) queueTask(id, retry, revision string, values paramValues) (string, error) {
	s, err := b.library()
	if err != nil {
		return "", err
	}
	var key string
	err = s.write(func(tx *sql.Tx) error {
		task, err := getTask(tx, id)
		if err != nil {
			return err
		}
		if revision != "" && task.Revision != revision {
			return errConflict
		}
		if task.Approval == "" {
			return errReviewTask
		}
		if busyTask(tx, id) {
			return errors.New("该任务已在排队或执行中")
		}
		if err := checkTaskRole(tx, task); err != nil {
			return err
		}
		r := newRun(task, "manual", time.Now().UnixMilli())
		if retry != "" {
			prev, err := getRun(tx, retry)
			if err != nil || prev.TaskID != id {
				return errors.New("找不到原运行")
			}
			if revision != "" && prev.Status != "failed" && prev.Status != "interrupted" && prev.Status != "skipped" {
				return errors.New("只能重试失败、中断或跳过的记录")
			}
			r.Retry = prev.ID
			r.Planned = prev.Planned
			if r.Planned == 0 {
				r.Planned = prev.Created
			}
			values = prev.Values
		}
		at := r.Created
		if r.Planned != 0 {
			at = r.Planned
		}
		loc, e := workspaceLocation(tx)
		if e != nil {
			return e
		}
		binding, e := bindParameters(tx, task, values, time.UnixMilli(at).In(loc), true)
		if e != nil {
			return e
		}
		r.Values = binding.values
		r.Labels = binding.labels
		key = r.ID
		return insertRun(tx, r)
	})
	return key, err
}
