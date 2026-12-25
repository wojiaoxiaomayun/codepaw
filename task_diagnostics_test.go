package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
)

func TestTaskDiagnosticsLocalServer(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_LOCAL") != "1" {
		t.Skip("opt in to the local app-server check")
	}
	t.Setenv("CODEX_HOME", t.TempDir())
	b := testBoard(t, t.TempDir())
	cmd, err := newCommand()
	mustOK(t, err)
	b.rpc, err = launch(cmd, func(string) {})
	mustOK(t, err)
	defer b.rpc.stop()
	task := testTask(t, b)
	mustOK(t, b.SaveTask(task, "sandbox status only", ""))
	task, err = getTask(b.store.db, task.ID)
	mustOK(t, err)
	now, err := b.TaskSandboxStatus(t.Context(), task.ID)
	mustOK(t, err)
	if now == nil || now.Readiness == "unknown" {
		t.Fatalf("sandbox readiness unavailable: %+v", now)
	}
	id, err := b.QueueTask(task.ID, "")
	mustOK(t, err)
	_, err = b.ClaimTask(t.Context(), id, task.Revision)
	mustOK(t, err)
	run, err := b.RecordTask(id, runProgress{Status: "interrupted"})
	mustOK(t, err)
	if run.WindowsSandbox == nil || run.WindowsSandbox.Readiness != now.Readiness || run.WindowsSandbox.ObservedAt < now.ObservedAt {
		t.Fatalf("status not preserved: %+v", run.WindowsSandbox)
	}
	t.Logf("isolated profile: mode %s, readiness %s", now.Mode, now.Readiness)
}

func TestTaskSandboxStatusProjection(t *testing.T) {
	for _, test := range []struct{ mode, readiness, enabled string }{
		{"elevated", "ready", "true"},
		{"unelevated", "ready", "true"},
		{"mxc", "ready", "true"},
		{"unknown", "notConfigured", "false"},
		{"unknown", "updateRequired", "null"},
		{"disabled", "unknown", "false"},
		{"unknown", "unknown", "null"},
	} {
		t.Run(test.mode+"-"+test.readiness, func(t *testing.T) {
			cwd := t.TempDir()
			got := readSandboxStatus(t.Context(), cwd, func(ctx context.Context, method string, params any) (json.RawMessage, error) {
				if _, ok := ctx.Deadline(); !ok {
					t.Fatal("unbounded probe")
				}
				switch method {
				case "config/read":
					if params.(object)["cwd"] != cwd || params.(object)["includeLayers"] != false {
						t.Fatal(params)
					}
					mode := test.mode
					if mode == "unknown" {
						mode = "HIDDEN"
					}
					return json.Marshal(object{"config": object{"windows": object{"sandbox": mode}, "secret": "HIDDEN"}})
				case "windowsSandbox/readiness":
					if test.readiness == "unknown" {
						return nil, errors.New("unsupported HIDDEN")
					}
					return json.Marshal(object{"status": test.readiness, "extra": "HIDDEN"})
				default:
					t.Fatalf("unexpected RPC %s", method)
					return nil, nil
				}
			})
			public, err := json.Marshal(got)
			mustOK(t, err)
			enabled, _ := json.Marshal(got.Enabled)
			if got.Mode != test.mode || got.Readiness != test.readiness || string(enabled) != test.enabled || got.ObservedAt == 0 || strings.Contains(string(public), "HIDDEN") {
				t.Fatalf("bad status %s", public)
			}
		})
	}
}

func TestTaskRunDiagnosticsPersistAndUseOriginalSnapshot(t *testing.T) {
	b := testBoard(t, t.TempDir())
	task := testTask(t, b)
	task.Model, task.Effort, task.Structured = "model-A", "high", false
	mustOK(t, b.SaveTask(task, "HIDDEN prompt", ""))
	task, err := getTask(b.store.db, task.ID)
	mustOK(t, err)
	id, err := b.QueueTask(task.ID, "")
	mustOK(t, err)
	claim, err := b.ClaimTask(t.Context(), id, task.Revision)
	mustOK(t, err)
	want := *task.runConfig()
	if claim.Run.Configured == nil || *claim.Run.Configured != want {
		t.Fatal("missing configured model")
	}
	rt := &taskRuntime{Stage: "execution", ThreadSource: "start", SandboxPolicy: "readOnly", ApprovalPolicy: "on-request", EffectiveAccess: "read-only", Turn: &taskRunConfig{Model: "model-A", Effort: "high", Access: "read-only"}}
	_, err = b.RecordTask(id, runProgress{Status: "running", ThreadID: "thread", TurnID: "turn", ReadOnlyFallback: true, Runtime: rt})
	mustOK(t, err)
	_, err = b.RecordTask(id, runProgress{Status: "failed", Error: "execution failed"})
	mustOK(t, err)
	run, err := getRun(b.store.db, id)
	mustOK(t, err)
	if run.Runtime == nil || run.Runtime.Turn == nil || *run.Runtime.Turn != *rt.Turn || run.Runtime.EffectiveAccess != "read-only" || run.TurnID != "turn" || !run.ReadOnlyFallback || *run.Configured != want {
		t.Fatal(run)
	}
	doc, err := b.TaskDocument(task.ID)
	mustOK(t, err)
	task.Model, task.Access = "model-B", "full"
	mustOK(t, b.SaveTask(task, doc.Text, doc.Hash))
	saved, err := b.TaskRunConfigs(task.ID, []string{id, "missing"})
	mustOK(t, err)
	if len(saved) != 1 || saved[id] != want {
		t.Fatal(saved)
	}
	data, err := json.Marshal(saved)
	mustOK(t, err)
	if strings.Contains(string(data), "HIDDEN") {
		t.Fatal("snapshot body disclosed")
	}
	other, err := b.TaskRunConfigs("other", []string{id})
	mustOK(t, err)
	if len(other) != 0 {
		t.Fatal("cross-task snapshot")
	}
	if _, err = b.TaskRunConfigs(task.ID, make([]string, 51)); err == nil {
		t.Fatal("unbounded lookup")
	}
	retry, err := b.QueueTask(task.ID, id)
	mustOK(t, err)
	next, err := getRun(b.store.db, retry)
	mustOK(t, err)
	if next.Runtime != nil || next.WindowsSandbox != nil || next.TurnID != "" || next.Configured.Access != "full" || next.Configured.Model != "model-B" {
		t.Fatal(next)
	}
}
