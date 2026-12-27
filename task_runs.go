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
	"strings"
	"time"
	"unicode/utf8"
)

type taskFile struct {
	Path string `json:"path"`
	Size int64  `json:"size"`
}
type taskRun struct {
	Role       *runRole        `json:"role,omitempty"`
	ID         string          `json:"id"`
	TaskID     string          `json:"taskId"`
	Created    int64           `json:"created"`
	Planned    int64           `json:"planned"`
	Start      int64           `json:"start"`
	End        int64           `json:"end"`
	From       int64           `json:"from"`
	Until      int64           `json:"until"`
	Values     paramValues     `json:"values,omitempty"`
	Labels     paramValues     `json:"labels,omitempty"`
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

	Learned       []string `json:"learned,omitempty"`
	LearningError string   `json:"learningError,omitempty"`

	ReadOnlyFallback bool                  `json:"readOnlyFallback,omitempty"`
	Configured       *taskRunConfig        `json:"configured,omitempty"`
	WindowsSandbox   *windowsSandboxStatus `json:"windowsSandbox,omitempty"`
	Runtime          *taskRuntime          `json:"runtime,omitempty"`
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
	Role      *taskRolePlan `json:"role,omitempty"`
	Zone      string        `json:"zone"`
	Run       taskRun       `json:"run"`
	Text      string        `json:"text"`
	Resources []resource    `json:"resources"`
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
		r.Configured = t.runConfig()
		r.Runtime = &taskRuntime{Stage: "prepare"}
		r.Start = time.Now().UnixMilli()
		loc, err := workspaceLocation(tx)
		if err != nil {
			return err
		}
		out.Zone = loc.String()
		stamp := time.UnixMilli(r.Start).In(loc)
		r.Output = filepath.Join("outputs", stamp.Format("2006-01-02"), stamp.Format("150405")+"-"+r.ID[:8])
		out.Run = r
		return replaceRun(tx, r, "queued")
	})
	if err != nil {
		return
	}
	// The claim is durable before any file I/O. A crash can
	// interrupt this run, but another worker cannot dispatch it a second time.
	out.Run.WindowsSandbox = b.taskSandbox(ctx, t.Workspace)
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

var errConfirmTask = errors.New("任务说明或引用内容已变化，请核对后重新保存任务")
var errReviewTask = errors.New("此任务原先会自动读取外部数据，请核对任务说明和引用资源后重新保存")

func (s *workspaceStore) prepare(ctx context.Context, t taskDefinition, out *claim) error {
	if t.AppAccess != "" {
		if err := s.checkCodePawSkill(); err != nil {
			return err
		}
	}
	if t.Approval == "" {
		return errReviewTask
	}
	doc, err := readTaskDocument(t.Workspace)
	if err != nil {
		return err
	}
	var q queryOne = s.db
	var tx *sql.Tx
	if t.RoleID != "" {
		tx, err = s.db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		q = tx
	}
	refs, scope, err := taskInputs(q, t)
	if err != nil {
		if t.RoleID != "" && !errors.Is(err, errConfirmTask) {
			return fmt.Errorf("%w · 执行角色或依赖不可用 · %v", errConfirmTask, err)
		}
		return err
	}
	if t.RoleID != "" && scope != t.Approval {
		return fmt.Errorf("%w · 执行角色、资料或工具范围已变化", errConfirmTask)
	}
	if doc.Hash != t.Hash || scope != t.Approval {
		return errConfirmTask
	}
	loc, err := workspaceLocation(q)
	if err != nil {
		return err
	}
	at := out.Run.Created
	if out.Run.Planned != 0 {
		at = out.Run.Planned
	}
	binding, err := bindParameters(q, t, out.Run.Values, time.UnixMilli(at).In(loc), true)
	if err != nil {
		return err
	}
	refs = append(refs, binding.extra...)
	out.Text, err = binding.render(doc.Text)
	if err != nil {
		return err
	}
	size := len(out.Text)
	if t.RoleID != "" {
		n, err := prepareTaskRole(q, t, out, binding)
		if err != nil {
			return err
		}
		size += n
		if err = tx.Rollback(); err != nil {
			return err
		}
		// The single role plan already carries every direct task attachment.
		// Keep the resource snapshot, but never append those resources twice.
		refs = binding.entries
	}
	for i := range refs {
		r := &refs[i]
		if r.MCP != nil || r.Skill != nil {
			continue
		}
		if r.Text, err = binding.render(r.Text); err != nil {
			return err
		}
		for j := range r.Fields {
			if r.Fields[j].Value, err = binding.render(r.Fields[j].Value); err != nil {
				return err
			}
		}
	}
	if t.RoleID == "" {
		for _, r := range refs {
			size += len(r.Text)
			for _, f := range r.Fields {
				size += len(f.Value)
			}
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
	// Task snapshots describe the service and its policy, never the launch
	// arguments or connection settings. Dispatch resolves the saved revision.
	for i, r := range refs {
		if m := r.MCP; m != nil {
			refs[i].MCP = &mcpSpec{Source: m.Source, Transport: m.Transport, Allowed: m.Allowed}
		}
	}
	out.Resources = refs
	roleText := ""
	if out.Role != nil {
		roleText = out.Role.Text
	}
	snapshot, err := json.Marshal(struct {
		Text      string         `json:"text"`
		Resources []resource     `json:"resources"`
		Task      taskDefinition `json:"task"`
		Values    paramValues    `json:"values,omitempty"`
		Labels    paramValues    `json:"labels,omitempty"`
		Template  string         `json:"template,omitempty"`
		Role      *runRole       `json:"role,omitempty"`
		RoleText  string         `json:"roleText,omitempty"`
	}{out.Text, out.Resources, t, binding.values, binding.labels, doc.Text, out.Run.Role, roleText})
	if err != nil {
		return err
	}
	sandbox, err := json.Marshal(out.Run.WindowsSandbox)
	if err != nil {
		return err
	}
	if out.Run.Role != nil {
		meta, e := json.Marshal(out.Run.Role)
		if e != nil {
			return e
		}
		return changed(s.db.ExecContext(ctx, "UPDATE task_runs SET snapshot=?,body=json_set(body,'$.windowsSandbox',json(?),'$.role',json(?)) WHERE id=? AND status='running'", string(snapshot), string(sandbox), string(meta), out.Run.ID))
	}
	return changed(s.db.ExecContext(ctx, "UPDATE task_runs SET snapshot=?,body=json_set(body,'$.windowsSandbox',json(?)) WHERE id=? AND status='running'", string(snapshot), string(sandbox), out.Run.ID))
}

type runProgress struct {
	Runtime  *taskRuntime `json:"runtime,omitempty"`
	ThreadID string       `json:"threadId"`
	TurnID   string       `json:"turnId"`
	Tokens   int64        `json:"tokens"`
	Summary  string       `json:"summary"`
	Status   string       `json:"status"`
	Error    string       `json:"error"`

	ReadOnlyFallback bool `json:"readOnlyFallback,omitempty"`
}

// A worker may have claimed the run while the user was reviewing the request.
// Never record an interruption for a worker that is still executing.
func (b *Board) CancelQueuedTask(id, revision, runID string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		t, err := getTask(tx, id)
		if err != nil || t.Revision != revision {
			return errConflict
		}
		r, err := getRun(tx, runID)
		if err != nil || r.TaskID != id || r.Status != "queued" {
			return errConflict
		}
		r.Status, r.End, r.Error = "interrupted", time.Now().UnixMilli(), "已取消排队"
		return replaceRun(tx, r, "queued")
	})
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
	r.ReadOnlyFallback = r.ReadOnlyFallback || progress.ReadOnlyFallback
	if progress.Runtime != nil {
		r.Runtime = progress.Runtime
	}
	if progress.TurnID != "" {
		r.TurnID = progress.TurnID
	}
	r.Status = progress.Status
	var updates []projectFileChange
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
			if e = collectOutput(&r, t); e != nil {
				r.Level = "unknown"
				r.Error = strings.TrimSpace(r.Error + " " + e.Error())
			} else if canLearn(t, r) {
				if updates, e = taskUpdates(t, r); e != nil {
					r.LearningError = e.Error()
					updates = nil
				}
			}
		}
	default:
		err = errors.New("无效的运行状态")
		return
	}
	var finish func(error) error
	err = s.write(func(tx *sql.Tx) error {
		if err := replaceRun(tx, r, old); err != nil {
			return err
		}
		for _, f := range r.Files {
			if _, err := tx.Exec("INSERT INTO task_artifacts VALUES(?,?,?)", r.ID, f.Path, f.Size); err != nil {
				return err
			}
		}
		// Only the worker that won the terminal status transition may publish.
		if len(updates) > 0 {
			var e error
			finish, e = publishTaskUpdates(r, updates)
			if e != nil {
				r.LearningError = e.Error()
			} else {
				for _, file := range updates {
					r.Learned = append(r.Learned, file.path)
				}
			}
			return replaceRun(tx, r, r.Status)
		}
		return nil
	})
	if finish != nil {
		err = finish(err)
	}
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
func collectOutput(r *taskRun, t taskDefinition) error {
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
		if t.AutoLearn && strings.EqualFold(path, taskUpdateDir) && d.IsDir() {
			return fs.SkipDir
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
	if r.Status != "done" || !t.Structured {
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
