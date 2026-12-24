package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestComposerSuggestion(t *testing.T) {
	full := strings.Repeat("测", 239) + "🐾"
	for input, want := range map[string]string{
		`{"suggestion":"  继续测试  "}`:        "继续测试",
		`{"suggestion":"` + full + `"}`:    full,
		`{"suggestion":"` + full + `字"}`:   "",
		`{"suggestion":null}`:              "",
		`{"suggestion":"第一行\n第二行"}`:        "",
		`{"suggestion":"   "}`:             "",
		`{"suggestion":["继续"]}`:            "",
		`{"suggestion":"继续","extra":"说明"}`: "",
		`{"other":"继续"}`:                   "",
		`继续`:                               "",
	} {
		if got := composerSuggestion(input); got != want {
			t.Errorf("composerSuggestion(%s) = %q, want %q", input, got, want)
		}
	}
}

func TestManualPrediction(t *testing.T) {
	for _, count := range []int{-1, 0, 6} {
		if _, err := new(Board).PredictMessages(t.Context(), "chat", "turn", "", "", count); err == nil {
			t.Fatalf("invalid count %d", count)
		}
	}
	for _, tc := range []struct {
		count int
		raw   string
		want  []string
	}{
		{1, `{"suggestion":"继续"}`, []string{"继续"}},
		{2, `{"suggestions":["继续"," 继续 ","换行\n测试","  ","写测试","多余"]}`, []string{"继续", "写测试"}},
		{3, `{"suggestions":null}`, nil},
		{3, `{"suggestions":"格式有误"}`, nil},
		{3, `{"suggestions":["有效"],"extra":"无效"}`, nil},
	} {
		if got := composerChoices(tc.raw, tc.count); !slices.Equal(got, tc.want) {
			t.Fatalf("composerChoices(%s) = %v, expected %v", tc.raw, got, tc.want)
		}
	}
}

func TestOptimizePrompt(t *testing.T) {
	r, w := io.Pipe()
	defer r.Close()
	defer w.Close()
	c := &client{stdin: w, calls: map[string]chan envelope{}, done: make(chan struct{}), toolSource: sampleSource{"shared", "seed"}}
	b := &Board{rpc: c}
	for _, pair := range [][2]string{{"chat", ""}, {"", "turn"}} {
		if _, err := b.OptimizePrompt(t.Context(), pair[0], pair[1], "draft", "", ""); err == nil {
			t.Fatal("incomplete source must not fall back to shared thread")
		}
	}
	done := make(chan string, 1)
	go func() {
		result, err := b.OptimizePrompt(t.Context(), "chat", "turn", "改成异步", "model-C", "low")
		if err != nil {
			t.Error(err)
		}
		done <- result
	}()
	var req envelope
	mustOK(t, json.NewDecoder(r).Decode(&req))
	var p object
	mustOK(t, json.Unmarshal(req.Params, &p))
	if req.Method != "thread/sample" || p["threadId"] != "chat" || p["expectedTurnId"] != "turn" ||
		p["model"] != "model-C" || p["effort"] != "low" || p["threadSource"] != predictionSource ||
		!strings.Contains(p["prompt"].(string), "改成异步") {
		t.Fatal("optimization did not use the current turn")
	}
	c.mu.Lock()
	c.calls[string(req.ID)] <- envelope{Result: json.RawMessage(`{"text":"{\"prompt\":\"请改成异步。\"}","sourceTurnId":"turn"}`)}
	c.mu.Unlock()
	if got := <-done; got != "请改成异步。" || c.seq != 1 {
		t.Fatalf("wrong optimization result %q", got)
	}
}

func TestSampleRequestAndCancel(t *testing.T) {
	r, w := io.Pipe()
	defer r.Close()
	defer w.Close()
	c := &client{stdin: w, calls: map[string]chan envelope{}, done: make(chan struct{})}
	b := &Board{rpc: c}
	decoder := json.NewDecoder(r)
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := b.PredictMessage(ctx, "chat", "turn", "model-A", "low")
		done <- err
	}()
	var req struct {
		Method string
		ID     int
		Params object
	}
	mustOK(t, decoder.Decode(&req))
	p := req.Params
	if req.Method != "thread/sample" || p["threadId"] != "chat" || p["expectedTurnId"] != "turn" ||
		p["threadSource"] != "composer_predictions" || p["turnTrigger"] != "composer_predictions" ||
		p["model"] != "model-A" || p["effort"] != "low" || p["disableMcp"] != true ||
		p["interruptOnCancel"] != true || p["prompt"] != composerPrompt {
		t.Fatalf("wrong sampling request: %+v", req)
	}
	meta := p["responsesapiClientMetadata"].(object)
	if meta["prediction_source_thread_id"] != "chat" || meta["prediction_source_turn_id"] != "turn" {
		t.Fatalf("wrong sampling context: %+v", meta)
	}
	cancel()
	var abort struct {
		Method string
		ID     int
		Params struct{ RequestID int }
	}
	mustOK(t, decoder.Decode(&abort))
	if abort.Method != "thread/sample/cancel" || abort.ID == req.ID || abort.Params.RequestID != req.ID {
		t.Fatalf("wrong cancellation target: %+v", abort)
	}
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled sample: %v", err)
	}
}

func TestGitSampleRejectsForeignAndEmptyResults(t *testing.T) {
	for _, reply := range []string{
		`{"text":"stale","sourceTurnId":"old"}`,
		`{"text":null,"sourceTurnId":"turn"}`,
		`{"text":"   ","sourceTurnId":"turn"}`,
	} {
		r, w := io.Pipe()
		c := &client{stdin: w, calls: map[string]chan envelope{}, done: make(chan struct{}),
			toolSource: sampleSource{"git", "turn"}}
		done := make(chan error, 1)
		go func() {
			_, err := c.sampleGitMessage(t.Context(), "diff", "model-B", "high")
			done <- err
		}()
		var req envelope
		mustOK(t, json.NewDecoder(r).Decode(&req))
		var p object
		mustOK(t, json.Unmarshal(req.Params, &p))
		if req.Method != "thread/sample" || p["prompt"] != "diff" || p["model"] != "model-B" ||
			p["effort"] != "high" || p["threadSource"] != predictionSource || p["turnTrigger"] != predictionSource ||
			p["responsesapiClientMetadata"].(object)["prediction_trigger"] != "git_commit" {
			t.Fatalf("wrong Git request: %+v", p)
		}
		c.mu.Lock()
		c.calls[string(req.ID)] <- envelope{Result: json.RawMessage(reply)}
		c.mu.Unlock()
		r.Close()
		if err := <-done; err == nil || c.seq != 1 {
			t.Fatalf("bad sample accepted or retried: %s", reply)
		}
		w.Close()
	}
}
