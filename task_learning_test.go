package main

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func claimLearningRun(t *testing.T, b *Board, task taskDefinition) taskRun {
	t.Helper()
	id, err := b.QueueTask(task.ID, "")
	mustOK(t, err)
	claim, err := b.ClaimTask(t.Context(), id, task.Revision)
	mustOK(t, err)
	return claim.Run
}

func writeLearningFile(t *testing.T, dir, name, text string) {
	t.Helper()
	path := filepath.Join(dir, name)
	mustOK(t, os.MkdirAll(filepath.Dir(path), 0700))
	mustOK(t, os.WriteFile(path, []byte(text), 0600))
}

func TestTaskLearning(t *testing.T) {
	b := testBoard(t, t.TempDir())
	task := testTask(t, b)
	task.Structured = false
	mustOK(t, b.SaveTask(task, "整理报告", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	if task.AutoLearn {
		t.Fatal("learning must be opt-in")
	}
	dir := task.Workspace
	file := filepath.Join(dir, "TASK.md")
	before, err := os.Stat(file)
	mustOK(t, err)
	task.AutoLearn = true
	mustOK(t, b.SaveTask(task, "整理报告", task.Hash))
	task, err = getTask(b.store.db, task.ID)
	mustOK(t, err)
	if !task.AutoLearn {
		t.Fatal("setting not saved")
	}
	mustOK(t, b.SaveTaskMemory(task.ID, task.Revision, "", "按月汇总"))
	writeLearningFile(t, dir, "scripts/count.py", "old")
	writeLearningFile(t, dir, "references/user.md", "保留")
	r := claimLearningRun(t, b, task)
	out := filepath.Join(dir, r.Output)
	stage := filepath.Join(out, taskUpdateDir)
	files := map[string]string{
		"MEMORY.md":                "按月汇总\n已处理到 12 月",
		"references/log/fields.md": "字段含义",
		"scripts/count.py":         "print(1)",
	}
	for name, text := range files {
		writeLearningFile(t, stage, name, text)
	}
	writeLearningFile(t, out, "report.md", "报告")
	_, err = b.RecordTask(r.ID, runProgress{Status: "waiting"})
	mustOK(t, err)
	memory, err := b.TaskMemory(task.ID)
	mustOK(t, err)
	if memory.Text != "按月汇总" {
		t.Fatal("published while waiting")
	}
	done, err := b.RecordTask(r.ID, runProgress{Status: "done", Summary: "完成"})
	mustOK(t, err)
	if done.LearningError != "" || len(done.Files) != 1 || done.Files[0].Path != "report.md" || len(done.Learned) != len(files) {
		t.Fatal(done)
	}
	saved, err := getRun(b.store.db, r.ID)
	mustOK(t, err)
	if _, err := os.Stat(stage); !os.IsNotExist(err) {
		t.Fatal("kept redundant copies after publishing")
	}
	for name, text := range files {
		data, err := os.ReadFile(filepath.Join(dir, name))
		mustOK(t, err)
		if string(data) != text || !slices.Contains(saved.Learned, name) {
			t.Fatalf("missing update %s", name)
		}
	}
	after, err := os.Stat(file)
	mustOK(t, err)
	if !os.SameFile(before, after) || !after.ModTime().Equal(before.ModTime()) {
		t.Fatal("rewrote task instructions")
	}
	r = claimLearningRun(t, b, task)
	done, err = b.RecordTask(r.ID, runProgress{Status: "done"})
	mustOK(t, err)
	if done.LearningError != "" || len(done.Learned) != 0 {
		t.Fatal(done)
	}
	memory, err = b.TaskMemory(task.ID)
	mustOK(t, err)
	data, err := os.ReadFile(filepath.Join(dir, "references/user.md"))
	mustOK(t, err)
	if memory.Text != files["MEMORY.md"] || string(data) != "保留" {
		t.Fatal("lost existing files")
	}
	task.AutoLearn = false
	mustOK(t, b.SaveTask(task, "整理报告", task.Hash))
	task, err = getTask(b.store.db, task.ID)
	mustOK(t, err)
	r = claimLearningRun(t, b, task)
	writeLearningFile(t, filepath.Join(dir, r.Output), taskUpdateDir+"/MEMORY.md", "关闭后不写入")
	done, err = b.RecordTask(r.ID, runProgress{Status: "done"})
	mustOK(t, err)
	memory, err = b.TaskMemory(task.ID)
	mustOK(t, err)
	if task.AutoLearn || len(done.Learned) != 0 || memory.Text != files["MEMORY.md"] {
		t.Fatal("disabling learning changed memory")
	}
}

func TestTaskLearningGuards(t *testing.T) {
	for _, name := range []string{"off", "failed", "interrupted", "read-only", "fallback", "bad-result", "unknown", "forbidden", "oversize", "conflict", "link"} {
		t.Run(name, func(t *testing.T) {
			b := testBoard(t, t.TempDir())
			task := testTask(t, b)
			task.AutoLearn = name != "off"
			task.Structured = name == "bad-result" || name == "unknown"
			if name == "read-only" {
				task.Access = "read-only"
			}
			mustOK(t, b.SaveTask(task, "原任务", ""))
			task, err := getTask(b.store.db, task.ID)
			mustOK(t, err)
			r := claimLearningRun(t, b, task)
			out := filepath.Join(task.Workspace, r.Output)
			stage := filepath.Join(out, taskUpdateDir)
			writeLearningFile(t, stage, "MEMORY.md", "不应生效")
			writeLearningFile(t, stage, "scripts/helper.py", "print(1)")
			progress := runProgress{Status: "done"}
			wantMemory := ""
			switch name {
			case "failed", "interrupted":
				progress.Status = name
			case "fallback":
				_, err = b.RecordTask(r.ID, runProgress{Status: "running", ReadOnlyFallback: true})
				mustOK(t, err)
			case "unknown":
				writeLearningFile(t, out, "result.json", `{"summary":"不完整","level":"unknown"}`)
			case "forbidden":
				writeLearningFile(t, stage, "TASK.md", "禁止改写")
			case "oversize":
				writeLearningFile(t, stage, "MEMORY.md", strings.Repeat("x", 128<<10+1))
			case "conflict":
				wantMemory = "外部编辑"
				writeLearningFile(t, task.Workspace, "MEMORY.md", wantMemory)
				later := time.UnixMilli(r.Start + 1000)
				mustOK(t, os.Chtimes(filepath.Join(task.Workspace, "MEMORY.md"), later, later))
			case "link":
				if err := os.Symlink(task.Workspace, filepath.Join(task.Workspace, "references", "link")); err != nil {
					t.Skip(err)
				}
				writeLearningFile(t, stage, "references/link/other.md", "禁止越过链接")
			}
			done, err := b.RecordTask(r.ID, progress)
			mustOK(t, err)
			if name == "forbidden" || name == "oversize" || name == "conflict" || name == "link" {
				if done.LearningError == "" || done.Error != "" || done.Status != "done" {
					t.Fatal(done)
				}
			}
			doc, err := b.TaskDocument(task.ID)
			mustOK(t, err)
			memory, err := b.TaskMemory(task.ID)
			mustOK(t, err)
			_, err = os.Stat(filepath.Join(task.Workspace, "scripts/helper.py"))
			if doc.Text != "原任务" || memory.Text != wantMemory || len(done.Learned) > 0 || !errors.Is(err, os.ErrNotExist) {
				t.Fatal("unapproved change", done)
			}
		})
	}
}

func TestTaskLearningRollback(t *testing.T) {
	b := testBoard(t, t.TempDir())
	task := testTask(t, b)
	task.AutoLearn = true
	mustOK(t, b.SaveTask(task, "汇总", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	mustOK(t, b.SaveTaskMemory(task.ID, task.Revision, "", "已核对"))
	r := claimLearningRun(t, b, task)
	out := filepath.Join(task.Workspace, r.Output)
	writeLearningFile(t, out, "result.json", `{"summary":"发现异常","level":"warning"}`)
	writeLearningFile(t, out, taskUpdateDir+"/MEMORY.md", "已核对，新进度")
	writeLearningFile(t, out, taskUpdateDir+"/scripts/check.py", "print(42)")
	_, err = b.store.db.Exec(`CREATE TRIGGER reject_learning BEFORE UPDATE ON task_runs
		WHEN json_type(NEW.body, '$.learned') IS NOT NULL BEGIN SELECT RAISE(ABORT, 'failed commit'); END`)
	mustOK(t, err)
	if _, err = b.RecordTask(r.ID, runProgress{Status: "done"}); err == nil {
		t.Fatal("expected a database error")
	}
	doc, err := b.TaskMemory(task.ID)
	mustOK(t, err)
	_, err = os.Stat(filepath.Join(task.Workspace, "scripts/check.py"))
	if doc.Text != "已核对" || !os.IsNotExist(err) {
		t.Fatal("did not roll back task updates")
	}
	_, err = b.store.db.Exec("DROP TRIGGER reject_learning")
	mustOK(t, err)
	done, err := b.RecordTask(r.ID, runProgress{Status: "done"})
	mustOK(t, err)
	if done.LearningError != "" || done.Level != "warning" || len(done.Learned) != 2 {
		t.Fatal(done)
	}
}
