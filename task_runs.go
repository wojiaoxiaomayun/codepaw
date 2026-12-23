package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type taskFile struct {
	Path string `json:"path"`
	Size int64  `json:"size"`
}
type taskRun struct {
	ID         string          `json:"id"`
	TaskID     string          `json:"taskId"`
	Created    int64           `json:"created"`
	Planned    int64           `json:"planned"`
	Start      int64           `json:"start"`
	End        int64           `json:"end"`
	From       int64           `json:"from"`
	Until      int64           `json:"until"`
	LastMissed int64           `json:"lastMissed"`
	Missed     int             `json:"missed"`
	Source     string          `json:"source"`
	Retry      string          `json:"retry"`
	Workspace  string          `json:"workspace"`
	Output     string          `json:"output"`
	ThreadID   string          `json:"threadId"`
	TurnID     string          `json:"turnId"`
	Tokens     int64           `json:"tokens"`
	Status     string          `json:"status"`
	Error      string          `json:"error"`
	Level      string          `json:"level"`
	Summary    string          `json:"summary"`
	Result     json.RawMessage `json:"result,omitempty"`
	Files      []taskFile      `json:"files"`
}

func insertRun(tx *sql.Tx, r taskRun) error {
	var due any
	if r.Source == "scheduled" {
		due = r.Planned
	}
	raw, err := json.Marshal(r)
	if err != nil {
		return err
	}
	_, err = tx.Exec("INSERT INTO task_runs(id,task,status,planned,body) VALUES(?,?,?,?,?)", r.ID, r.TaskID, r.Status, due, string(raw))
	return err
}
func getRun(q queryOne, id string) (r taskRun, err error) {
	var raw string
	if err = q.QueryRow("SELECT body FROM task_runs WHERE id=?", id).Scan(&raw); err == nil {
		err = json.Unmarshal([]byte(raw), &r)
	}
	return
}
func replaceRun(tx *sql.Tx, r taskRun, expected string) error {
	raw, err := json.Marshal(r)
	if err != nil {
		return err
	}
	return changed(tx.Exec("UPDATE task_runs SET body=?,status=? WHERE id=? AND status=?", string(raw), r.Status, r.ID, expected))
}

type claim struct {
	Zone      string     `json:"zone"`
	Run       taskRun    `json:"run"`
	Text      string     `json:"text"`
	Resources []resource `json:"resources"`
	Data      []string   `json:"data"`
}

// Windows like "7d" remain valid for existing tasks. Day offsets use the
// workspace clock, including across daylight saving transitions.
func recentDays(window string) int {
	n, err := strconv.Atoi(strings.TrimSuffix(window, "d"))
	if err != nil || n < 1 || n > 365 || strconv.Itoa(n)+"d" != window {
		return 0
	}
	return n
}

func historyWindow(t taskDefinition, at int64, loc *time.Location) (int64, int64) {
	now := time.UnixMilli(at).In(loc)
	midnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	switch t.History {
	case "today":
		return midnight.UnixMilli(), at
	case "month":
		return midnight.AddDate(0, 0, 1-now.Day()).UnixMilli(), at
	case "week":
		return midnight.AddDate(0, 0, -(int(now.Weekday())+6)%7).UnixMilli(), at
	case "yesterday":
		return midnight.AddDate(0, 0, -1).UnixMilli(), midnight.UnixMilli()
	}
	if days := recentDays(t.History); days > 0 {
		return now.AddDate(0, 0, -days).UnixMilli(), at
	}
	return 0, 0
}

func (b *Board) ClaimTask(ctx context.Context, id, revision string) (out claim, err error) {
	s, err := b.library()
	if err != nil {
		return
	}
	var t taskDefinition
	err = s.write(func(tx *sql.Tx) error {
		r, e := getRun(tx, id)
		if e != nil || r.Status != "queued" {
			return errConflict
		}
		t, e = getTask(tx, r.TaskID)
		if e != nil || t.Revision != revision {
			return errConflict
		}
		r.Status = "running"
		r.Start = time.Now().UnixMilli()
		at := r.Planned
		if at == 0 {
			at = r.Created
		}
		loc, err := workspaceLocation(tx)
		if err != nil {
			return err
		}
		out.Zone = loc.String()
		if r.Until == 0 {
			r.From, r.Until = historyWindow(t, at, loc)
		}
		stamp := time.UnixMilli(r.Start).In(loc)
		r.Output = filepath.Join("outputs", stamp.Format("2006-01-02"), stamp.Format("150405")+"-"+r.ID[:8])
		out.Run = r
		return replaceRun(tx, r, "queued")
	})
	if err != nil {
		return
	}
	// The claim is durable before any file I/O or remote access. A crash can
	// interrupt this run, but another worker cannot dispatch it a second time.
	err = s.prepare(ctx, t, &out)
	if err != nil {
		cause := err.Error()
		e := s.write(func(tx *sql.Tx) error {
			r := out.Run
			r.End = time.Now().UnixMilli()
			r.Status = "failed"
			r.Error = cause
			if errors.Is(err, errConfirmTask) {
				current, e := getTask(tx, t.ID)
				if e != nil {
					return e
				}
				if current.Next != 0 {
					current.Next = 0
					current.Plan.Paused = true
					if e = updateTask(tx, current); e != nil {
						return e
					}
				}
			}
			return replaceRun(tx, r, "running")
		})
		if e != nil {
			err = e
		}
	}
	return
}

var errConfirmTask = errors.New("任务正文或访问范围已变化，请打开任务核对后重新保存")

func (s *workspaceStore) prepare(ctx context.Context, t taskDefinition, out *claim) error {
	doc, err := readTaskDocument(t.Workspace)
	if err != nil {
		return err
	}
	refs, scope, err := taskInputs(s.db, t)
	if err != nil {
		return err
	}
	if doc.Hash != t.Hash || scope != t.Approval {
		return errConfirmTask
	}
	size := len(doc.Text)
	for _, r := range refs {
		size += len(r.Text)
		for _, f := range r.Fields {
			size += len(f.Value)
		}
	}
	if size > 512<<10 {
		return errors.New("任务上下文过长，请精简资源")
	}
	root, err := os.OpenRoot(t.Workspace)
	if err != nil {
		return err
	}
	defer root.Close()
	if err = root.MkdirAll(filepath.Dir(out.Run.Output), 0700); err != nil {
		return err
	}
	if err = root.Mkdir(out.Run.Output, 0700); err != nil {
		return err
	}
	out.Text = doc.Text
	out.Resources = []resource{}
	out.Data = []string{}
	for _, r := range refs {
		if t.Fetch && r.Endpoint != "" {
			data, err := s.readSource(ctx, r.ID, r.Revision)
			if err != nil {
				return fmt.Errorf("%s · %w", r.Name, err)
			}
			size += len(data)
			if size > 512<<10 {
				return errors.New("数据源返回内容过长，请缩小范围")
			}
			out.Data = append(out.Data, r.Name+"\n"+data)
		}
		r.Credential = ""
		out.Resources = append(out.Resources, r)
	}
	if t.Fetch && len(out.Data) == 0 {
		return errors.New("没有已授权的只读数据源")
	}
	snapshot, err := json.Marshal(struct {
		Text      string         `json:"text"`
		Resources []resource     `json:"resources"`
		Task      taskDefinition `json:"task"`
	}{doc.Text, out.Resources, t})
	if err != nil {
		return err
	}
	return changed(s.db.Exec("UPDATE task_runs SET snapshot=? WHERE id=? AND status='running'", string(snapshot), out.Run.ID))
}

type runProgress struct {
	ThreadID string `json:"threadId"`
	TurnID   string `json:"turnId"`
	Tokens   int64  `json:"tokens"`
	Summary  string `json:"summary"`
	Status   string `json:"status"`
	Error    string `json:"error"`
}

func (b *Board) RecordTask(id string, progress runProgress) (r taskRun, err error) {
	s, err := b.library()
	if err != nil {
		return
	}
	r, err = getRun(s.db, id)
	if err != nil {
		return
	}
	old := r.Status
	if old != "running" && old != "waiting" && !(old == "queued" && progress.Status == "interrupted") {
		err = errConflict
		return
	}
	if progress.ThreadID != "" {
		r.ThreadID = progress.ThreadID
	}
	if progress.TurnID != "" {
		r.TurnID = progress.TurnID
	}
	r.Status = progress.Status
	switch progress.Status {
	case "running", "waiting":
	case "done", "failed", "interrupted":
		r.End = time.Now().UnixMilli()
		r.Tokens = progress.Tokens
		r.Error = progress.Error
		r.Summary = progress.Summary
		if r.Output != "" {
			t, e := getTask(s.db, r.TaskID)
			if e != nil {
				return r, e
			}
			if e = collectOutput(&r, t.Structured); e != nil {
				r.Level = "unknown"
				r.Error = strings.TrimSpace(r.Error + " " + e.Error())
			}
		}
	default:
		err = errors.New("无效的运行状态")
		return
	}
	err = s.write(func(tx *sql.Tx) error {
		if err := replaceRun(tx, r, old); err != nil {
			return err
		}
		for _, f := range r.Files {
			if _, err := tx.Exec("INSERT INTO task_artifacts VALUES(?,?,?)", r.ID, f.Path, f.Size); err != nil {
				return err
			}
		}
		return nil
	})
	return
}
func outputRoot(r taskRun) (*os.Root, error) {
	if !filepath.IsLocal(r.Output) {
		return nil, errors.New("尚无产出目录")
	}
	root, err := os.OpenRoot(r.Workspace)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	return root.OpenRoot(r.Output)
}
func limitedText(root *os.Root, file string, max int64) (string, error) {
	f, err := root.Open(file)
	if err != nil {
		return "", err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, max+1))
	if err != nil || int64(len(data)) > max || !utf8.Valid(data) || strings.IndexByte(string(data), 0) >= 0 {
		return "", errors.New("文件过大或非文本，无法预览")
	}
	return string(data), nil
}
func collectOutput(r *taskRun, structured bool) error {
	root, err := outputRoot(*r)
	if err != nil {
		return err
	}
	defer root.Close()
	names := map[string]bool{}
	err = fs.WalkDir(root.FS(), ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !d.Type().IsRegular() {
			return nil
		}
		if len(names) >= 500 {
			return errors.New("单次运行超过 500 个文件，请打开产出目录查看")
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		names[path] = true
		r.Files = append(r.Files, taskFile{path, info.Size()})
		return nil
	})
	if err != nil {
		return err
	}
	// In a free-form task, result.json can be an ordinary user artifact.
	if r.Status != "done" || !structured {
		return nil
	}
	if !names["result.json"] {
		return errors.New("缺少约定的 result.json")
	}
	raw, err := limitedText(root, "result.json", 128<<10)
	if err != nil {
		return err
	}
	var data struct {
		Level     string              `json:"level,omitempty"`
		Summary   string              `json:"summary"`
		Fields    map[string]any      `json:"fields,omitempty"`
		Metrics   map[string]*float64 `json:"metrics,omitempty"`
		Artifacts []string            `json:"artifacts,omitempty"`
	}
	if json.Unmarshal([]byte(raw), &data) != nil || strings.TrimSpace(data.Summary) == "" {
		return errors.New("请检查 result.json 的格式和摘要")
	}
	switch data.Level {
	case "", "normal", "warning", "abnormal", "unknown":
	default:
		return errors.New("无法识别结果等级")
	}
	for _, p := range data.Artifacts {
		if !names[filepath.ToSlash(p)] {
			return errors.New("结果中列出的文件不存在或超出本次目录")
		}
	}
	for name, metric := range data.Metrics {
		if strings.TrimSpace(name) == "" || metric == nil {
			return errors.New("result.json 的指标名称或数值无效")
		}
	}
	for name, value := range data.Fields {
		if strings.TrimSpace(name) == "" || data.Metrics[name] != nil {
			return errors.New("结果字段名不能为空或与指标重名")
		}
		switch value.(type) {
		case string, float64, bool, nil:
		default:
			return errors.New("结果字段只支持文本、数字、布尔值或空值")
		}
	}
	// Keep extra output fields in the original report only.
	r.Result, err = json.Marshal(data)
	if err != nil {
		return err
	}
	r.Level = data.Level
	r.Summary = data.Summary
	return nil
}

func (b *Board) TaskPreview(id, path string) (string, error) {
	s, err := b.library()
	if err != nil {
		return "", err
	}
	if path == "" {
		var raw string
		err = s.db.QueryRow("SELECT snapshot FROM task_runs WHERE id=?", id).Scan(&raw)
		if err != nil {
			return "", errors.New("本次没有输入快照")
		}
		return raw, nil
	}
	r, err := getRun(s.db, id)
	if err != nil {
		return "", err
	}
	var size int64
	if s.db.QueryRow("SELECT size FROM task_artifacts WHERE run=? AND path=?", id, path).Scan(&size) != nil {
		return "", errors.New("未登记的文件")
	}
	root, err := outputRoot(r)
	if err != nil {
		return "", err
	}
	defer root.Close()
	return limitedText(root, filepath.FromSlash(path), 1<<20)
}
