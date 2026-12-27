package main

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
)

const taskSchema = `
CREATE TABLE tasks(id TEXT PRIMARY KEY,workspace TEXT NOT NULL,revision TEXT NOT NULL,next INTEGER NOT NULL,archived INTEGER DEFAULT 0,body TEXT NOT NULL CHECK(json_valid(body)));
CREATE UNIQUE INDEX task_directory ON tasks(workspace) WHERE archived=0;
CREATE INDEX due_tasks ON tasks(next) WHERE archived=0 AND next>0;
CREATE TABLE task_resources(task TEXT REFERENCES tasks,resource TEXT REFERENCES resources,PRIMARY KEY(task,resource));
CREATE TABLE task_runs(id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks, status TEXT NOT NULL,planned INTEGER,body TEXT NOT NULL CHECK(json_valid(body)),snapshot TEXT);
CREATE UNIQUE INDEX live_run ON task_runs(task) WHERE status IN ('queued','running','waiting');
CREATE UNIQUE INDEX scheduled_run ON task_runs(task,planned) WHERE planned IS NOT NULL;
CREATE INDEX task_history ON task_runs(task);
CREATE TABLE task_artifacts(run TEXT REFERENCES task_runs ON DELETE CASCADE, path TEXT, size INTEGER,PRIMARY KEY(run,path));
`

func init() {
	snapshotQueries["tasks"] = "SELECT body FROM tasks WHERE archived=0 ORDER BY rowid DESC"
	snapshotQueries["runs"] = "SELECT r.body FROM task_runs r JOIN tasks t ON r.task=t.id WHERE t.archived=0 ORDER BY r.rowid DESC"
}

type taskDefinition struct {
	ID         string      `json:"id"`
	Revision   string      `json:"revision"`
	Workspace  string      `json:"workspace"`
	Name       string      `json:"name"`
	Hash       string      `json:"hash"`
	Approval   string      `json:"approval"`
	Plan       schedule    `json:"plan"`
	Next       int64       `json:"next"`
	Model      string      `json:"model"`
	Access     string      `json:"access"`
	Effort     string      `json:"effort"`
	Session    string      `json:"session"`
	Target     string      `json:"target"`
	RoleID     string      `json:"roleId,omitempty"`
	Refs       []string    `json:"refs"`
	Params     []parameter `json:"params,omitempty"`
	AppAccess  string      `json:"appAccess,omitempty"`
	History    string      `json:"history"`
	Paths      []string    `json:"paths"`
	AutoLearn  bool        `json:"autoLearn"`
	Structured bool        `json:"structured"`
	Notify     string      `json:"notify"`
}
type queryOne interface{ QueryRow(string, ...any) *sql.Row }

func getTask(q queryOne, id string) (t taskDefinition, err error) {
	var raw string
	if err = q.QueryRow("SELECT body FROM tasks WHERE id=? AND archived=0", id).Scan(&raw); err == nil {
		err = json.Unmarshal([]byte(raw), &t)
	}
	return
}
func busyTask(q queryOne, id string) bool {
	var n int
	return q.QueryRow("SELECT count(*) FROM task_runs WHERE task=? AND status IN ('queued','running','waiting')", id).Scan(&n) != nil || n > 0
}
func updateTask(tx *sql.Tx, t taskDefinition) error {
	previous := t.Revision
	t.Revision = uuid.NewString()
	raw, err := json.Marshal(t)
	if err != nil {
		return err
	}
	dir := strings.ToLower(filepath.Clean(t.Workspace))
	if previous == "" {
		err = changed(tx.Exec("INSERT OR IGNORE INTO tasks(id,workspace,revision,next,body) VALUES(?,?,?,?,?)", t.ID, dir, t.Revision, t.Next, string(raw)))
	} else {
		err = changed(tx.Exec("UPDATE tasks SET workspace=?,revision=?,next=?,body=? WHERE id=? AND revision=? AND archived=0", dir, t.Revision, t.Next, string(raw), t.ID, previous))
	}
	return err
}
func digest(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }

// Check the fields of all referenced resources, including nested references.
var oldHistoryWindow = regexp.MustCompile(`^(today|yesterday|week|month|[1-9][0-9]{0,2}d)$`)

func taskInputs(q queryOne, t taskDefinition) ([]resource, string, error) {
	h := sha256.New()
	if t.RoleID != "" {
		r, err := workRole(q, t.RoleID)
		if err != nil {
			return nil, "", err
		}
		// Sign the actual instructions and member ordering. Cosmetic edits
		// (including a new avatar or archiving) leave the approval intact.
		json.NewEncoder(h).Encode([]any{"role", r.ID, r.Name, r.Description, r.Groups, t.Refs})
		t.Refs = roleRoots(t.Refs, r)
	}
	all := []resource{}
	kinds := map[string]string{}
	var visit func(string) error
	visit = func(id string) error {
		if _, seen := kinds[id]; seen {
			return nil
		}
		var r resource
		var body string
		if q.QueryRow("SELECT body FROM resources WHERE id=?", id).Scan(&body) != nil || json.Unmarshal([]byte(body), &r) != nil || r.Kind == "分组" {
			return errors.New("引用资源失效，请编辑任务")
		}
		kinds[id] = r.Kind
		all = append(all, r)
		for _, sub := range r.Refs {
			if err := visit(sub); err != nil {
				return err
			}
		}
		return nil
	}
	for _, id := range t.Refs {
		if err := visit(id); err != nil {
			return nil, "", err
		}
	}
	// Sign default resource dependencies too. Only the actual selection will
	// be appended to the prompt when the run is bound.
	explicit := len(all)
	for _, id := range withDefaults(nil, t.Params) {
		if err := visit(id); err != nil {
			return nil, "", err
		}
	}
	for i := 0; i < len(all); i++ {
		for _, id := range withDefaults(nil, all[i].Params) {
			if err := visit(id); err != nil {
				return nil, "", err
			}
		}
	}
	if t.AutoLearn {
		json.NewEncoder(h).Encode("autoLearn")
	}
	if len(t.Params) > 0 {
		json.NewEncoder(h).Encode(t.Params)
	}
	if t.AppAccess != "" {
		if t.AppAccess != "read" && t.AppAccess != "todos" {
			return nil, "", errors.New("无效的 CodePaw 授权范围")
		}
		json.NewEncoder(h).Encode([]string{"codepaw_app", t.AppAccess})
	}
	for _, r := range all {
		if t.RoleID != "" {
			json.NewEncoder(h).Encode([]any{r.ID, r.Kind, r.Name, r.Refs, r.Text, r.Tags})
		}
		if r.Kind == "MCP" {
			if t.RoleID != "" && r.MCP != nil && len(r.MCP.Allowed) == 0 {
				json.NewEncoder(h).Encode(r.MCP.Tools)
			}
			signature, err := mcpSignature(r)
			if err != nil {
				return nil, "", fmt.Errorf("%w · %s · %v", errConfirmTask, r.Name, err)
			}
			json.NewEncoder(h).Encode([]string{r.ID, signature})
			continue
		}
		if r.Kind == "Skill" {
			if r.Skill == nil || checkSkill(r) != nil {
				return nil, "", fmt.Errorf("%w · 请先在资源库同步技能 %s", errConfirmTask, r.Name)
			}
			json.NewEncoder(h).Encode([]string{r.ID, r.Skill.Hash})
			if len(r.Refs) > 0 {
				json.NewEncoder(h).Encode([]any{r.Refs, r.MCPTools})
			}
			continue
		}
		// Preserve the v5 signature of ordinary resources so existing schedules keep running.
		json.NewEncoder(h).Encode([]any{r.ID, r.Environment, r.Fields, "", ""})
		if len(r.Params) > 0 {
			json.NewEncoder(h).Encode(r.Params)
		}
		// A direct link can enable the service defaults even if it was already
		// visited through a skill that grants only a subset of its tools.
		for _, id := range r.Refs {
			if kinds[id] == "MCP" {
				json.NewEncoder(h).Encode([]string{r.ID, id})
			}
		}
	}
	return all[:explicit], fmt.Sprintf("%x", h.Sum(nil)), nil
}

func (b *Board) TaskRoot() (string, error) {
	s, e := b.library()
	if e != nil {
		return "", e
	}
	var root string
	err := s.db.QueryRow("SELECT value FROM state WHERE key='taskRoot'").Scan(&root)
	if err == sql.ErrNoRows {
		return filepath.Join(s.dir, "Tasks"), nil
	}
	return root, err
}
func (b *Board) SetTaskRoot(root string) error {
	if !filepath.IsAbs(root) {
		return errors.New("请选择绝对路径")
	}
	st, err := os.Stat(root)
	if err != nil || !st.IsDir() {
		return errors.New("任务根目录不可用")
	}
	s, e := b.library()
	if e != nil {
		return e
	}
	return s.write(func(tx *sql.Tx) error {
		_, err := tx.Exec("INSERT OR REPLACE INTO state VALUES('taskRoot',?)", filepath.Clean(root))
		return err
	})
}

type taskDocument struct {
	Text string `json:"text"`
	Hash string `json:"hash"`
}

func readTaskDocument(dir string) (taskDocument, error) {
	root, e := os.OpenRoot(dir)
	if e != nil {
		return taskDocument{}, e
	}
	defer root.Close()
	data, e := limitedText(root, "TASK.md", 512<<10)
	if e != nil {
		return taskDocument{}, e
	}
	return taskDocument{data, digest([]byte(data))}, nil
}

// TaskFolderDocument reads only TASK.md, also when relocating a task.
func (b *Board) TaskFolderDocument(path string) (taskDocument, error) {
	dir, err := projectDirectory(path)
	if err != nil {
		return taskDocument{}, err
	}
	doc, err := readTaskDocument(dir)
	if os.IsNotExist(err) {
		return taskDocument{}, nil
	}
	return doc, err
}

func (b *Board) TaskDocument(id string) (taskDocument, error) {
	s, e := b.library()
	if e != nil {
		return taskDocument{}, e
	}
	t, err := getTask(s.db, id)
	if err != nil {
		return taskDocument{}, err
	}
	return readTaskDocument(t.Workspace)
}

// Optional notes live with the reports. The caller can only edit MEMORY.md
// for an existing task, never an arbitrary path supplied by the WebView.
func readTaskMemory(root *os.Root) (taskDocument, error) {
	data, err := limitedText(root, "MEMORY.md", 128<<10)
	if os.IsNotExist(err) {
		return taskDocument{}, nil
	}
	if err != nil {
		return taskDocument{}, err
	}
	return taskDocument{data, digest([]byte(data))}, nil
}

func (b *Board) TaskMemory(id string) (taskDocument, error) {
	s, err := b.library()
	if err != nil {
		return taskDocument{}, err
	}
	t, err := getTask(s.db, id)
	if err != nil {
		return taskDocument{}, err
	}
	root, err := os.OpenRoot(t.Workspace)
	if err != nil {
		return taskDocument{}, err
	}
	defer root.Close()
	return readTaskMemory(root)
}

func (b *Board) SaveTaskMemory(id, revision, expected, text string) error {
	if len(text) > 128<<10 {
		return errors.New("任务记忆不能超过 128 KiB")
	}
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		t, err := getTask(tx, id)
		if err != nil || t.Revision != revision {
			return errConflict
		}
		if busyTask(tx, id) {
			return errors.New("任务执行中，请稍后再编辑记忆")
		}
		root, err := os.OpenRoot(t.Workspace)
		if err != nil {
			return err
		}
		defer root.Close()
		file := ".memory-" + uuid.NewString()
		defer root.Remove(file)
		if err := root.WriteFile(file, []byte(text), 0600); err != nil {
			return err
		}
		doc, err := readTaskMemory(root)
		if err != nil {
			return err
		}
		if doc.Hash != expected {
			return errors.New("MEMORY.md 已改变，请重新打开核对后保存")
		}
		return root.Rename(file, "MEMORY.md")
	})
}

func (b *Board) SaveTask(t taskDefinition, body, expected string) error {
	s, e := b.library()
	if e != nil {
		return e
	}
	t.Name = strings.TrimSpace(t.Name)
	if t.ID == "" || t.Name == "" || strings.TrimSpace(body) == "" || len(body) > 512<<10 {
		return errors.New("请填写名称和任务说明，说明上限 512 KiB")
	}
	if t.Access != "read-only" && t.Access != "workspace" && t.Access != "full" {
		return errors.New("请检查访问权限")
	}
	if t.Session == "target" && t.Target == "" {
		return errors.New("请选择目标会话")
	}
	switch t.History {
	case "":
		t.Paths = []string{}
	case "projects":
		if len(t.Paths) == 0 {
			return errors.New("请至少选择一个授权项目")
		}
	case "all":
		t.Paths = []string{}
	default:
		// Older versions stored a relative time window in this field.
		if !oldHistoryWindow.MatchString(t.History) {
			return errors.New("请检查会话授权范围")
		}
		if len(t.Paths) > 0 {
			t.History = "projects"
		} else {
			t.History = "all"
		}
	}
	if err := checkParameters(t.Params); err != nil {
		return err
	}
	loc, e := workspaceLocation(s.db)
	if e != nil {
		return e
	}
	t.Hash = digest([]byte(body))
	now := time.Now().UnixMilli()
	t.Next, e = t.Plan.next(now, loc)
	if e != nil {
		return e
	}
	if t.Plan.Kind == "once" && t.Next == 0 {
		return errors.New("请选择将来的时间")
	}
	if t.Plan.Paused {
		t.Next = 0
	}
	var prev taskDefinition
	if t.Revision != "" {
		prev, e = getTask(s.db, t.ID)
		if e != nil || prev.Revision != t.Revision {
			return errConflict
		}
		if reflect.DeepEqual(t.Plan, prev.Plan) {
			t.Next = prev.Next
		}
	}
	if t.Workspace == "" {
		if t.Revision != "" {
			return errors.New("请选择工作目录")
		}
		root, err := b.TaskRoot()
		if err != nil {
			return err
		}
		if err = os.MkdirAll(root, 0700); err != nil {
			return err
		}
		base := strings.TrimRight(strings.Map(func(c rune) rune {
			if c < 32 || strings.ContainsRune("<>:\"/\\|?*", c) {
				return '_'
			}
			return c
		}, t.Name), " .")
		if !filepath.IsLocal(base) || len(base) > 140 {
			return errors.New("请缩短任务名称或指定独立目录")
		}
		dir := filepath.Join(root, base)
		if err = os.Mkdir(dir, 0700); os.IsExist(err) {
			dir = filepath.Join(root, base+"-"+uuid.NewString()[:8])
			err = os.Mkdir(dir, 0700)
		}
		if err != nil {
			return err
		}
		t.Workspace = dir
	}
	if !filepath.IsAbs(t.Workspace) {
		return errors.New("请使用绝对路径")
	}
	t.Workspace, e = filepath.EvalSymlinks(t.Workspace)
	if e != nil {
		return e
	}
	old, err := readTaskDocument(t.Workspace)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	if expected != old.Hash {
		if expected == "" {
			return errors.New("目录已有 TASK.md，请选择独立空目录以免覆盖")
		}
		return errors.New("TASK.md 已变化，请重新打开编辑器核对内容")
	}
	root, err := os.OpenRoot(t.Workspace)
	if err != nil {
		return err
	}
	defer root.Close()
	for _, dir := range []string{"outputs", "scripts", "references"} {
		if err = root.MkdirAll(dir, 0700); err != nil {
			return err
		}
	}
	var temp string
	if old.Hash != t.Hash {
		temp = ".task-" + uuid.NewString()
		if err = root.WriteFile(temp, []byte(body), 0600); err != nil {
			return err
		}
		defer root.Remove(temp)
	}
	return s.write(func(tx *sql.Tx) error {
		current, err := workspaceLocation(tx)
		if err != nil {
			return err
		}
		if current.String() != loc.String() {
			return errConflict
		}
		if busyTask(tx, t.ID) {
			return errors.New("任务运行中，请结束后再修改")
		}
		_, t.Approval, err = taskInputs(tx, t)
		if err != nil {
			return err
		}
		if _, err = bindParameters(tx, t, nil, time.Now().In(loc), t.Plan.Kind != ""); err != nil {
			return err
		}
		if err = updateTask(tx, t); err != nil {
			return err
		}
		if _, err = tx.Exec("DELETE FROM task_resources WHERE task=?", t.ID); err != nil {
			return err
		}
		for _, id := range withDefaults(t.Refs, t.Params) {
			if _, err = tx.Exec("INSERT INTO task_resources VALUES(?,?)", t.ID, id); err != nil {
				return err
			}
		}
		check, err := readTaskDocument(t.Workspace)
		if err != nil && !os.IsNotExist(err) || check.Hash != expected {
			return errConflict
		}
		if temp != "" {
			return root.Rename(temp, "TASK.md")
		}
		return nil
	})
}
func (b *Board) ManageTask(id, revision, action string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		t, err := getTask(tx, id)
		if err != nil || t.Revision != revision {
			return errConflict
		}
		t.Next = 0
		switch action {
		case "delete":
			if busyTask(tx, id) {
				return errors.New("请先结束执行")
			}
			if _, err = tx.Exec("DELETE FROM task_resources WHERE task=?", id); err != nil {
				return err
			}
			return changed(tx.Exec("UPDATE tasks SET archived=1,next=0 WHERE id=?", id))
		case "pause":
			t.Plan.Paused = true
		case "cancel":
			t.Plan = schedule{}
		case "resume":
			if t.Approval == "" {
				return errReviewTask
			}
			if err := checkTaskRole(tx, t); err != nil {
				return err
			}
			t.Plan.Paused = false
			loc, err := workspaceLocation(tx)
			if err != nil {
				return err
			}
			t.Next, err = t.Plan.next(time.Now().UnixMilli(), loc)
			if _, e := bindParameters(tx, t, nil, time.Now().In(loc), true); e != nil {
				return e
			}
			if err != nil || t.Next == 0 {
				return errors.New("请重新设置执行时间")
			}
		default:
			return errors.New("无效操作")
		}
		return updateTask(tx, t)
	})
}
