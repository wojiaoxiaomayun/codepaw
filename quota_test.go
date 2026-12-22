package main

import (
	"context"
	"encoding/json"
	"os"
	"testing"
)

// Optional integration check. Never log account identifiers or credit balances.
func TestLocalQuota(t *testing.T) {
	if os.Getenv("CODEPAW_CHECK_QUOTA") != "1" {
		t.Skip("opt in to a read-only Codex usage check")
	}
	cmd, err := newCommand()
	if err != nil {
		t.Fatal(err)
	}
	c, err := launch(cmd, func(string) {})
	if err != nil {
		t.Fatal(err)
	}
	defer c.stop()
	board := &Board{rpc: c}
	result, err := board.Request(context.Background(), "account/rateLimits/read", "{}")
	if err != nil {
		t.Fatal(err)
	}
	var data struct {
		RateLimits            object
		RateLimitsByLimitId   map[string]object
		RateLimitResetCredits object
	}
	if err := json.Unmarshal([]byte(result), &data); err != nil {
		t.Fatal(err)
	}
	if data.RateLimits == nil && len(data.RateLimitsByLimitId) == 0 {
		t.Fatal("no rate limits in response")
	}
	t.Logf("groups=%d, plan=%t, credits=%t, resets=%t", len(data.RateLimitsByLimitId), data.RateLimits["planType"] != nil, data.RateLimits["credits"] != nil, data.RateLimitResetCredits != nil)
	for _, bucket := range data.RateLimitsByLimitId {
		t.Logf("bucket %v %v", bucket["limitId"], bucket["limitName"])
		for _, key := range []string{"primary", "secondary"} {
			if win, ok := bucket[key].(object); ok {
				t.Logf("%s: %v min, usage=%t, reset=%t", key, win["windowDurationMins"], win["usedPercent"] != nil, win["resetsAt"] != nil)
			}
		}
	}
}
