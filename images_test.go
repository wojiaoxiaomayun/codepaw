package main

import (
	"bytes"
	"encoding/json"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/egoist/mygo"
)

func TestImageAttachments(t *testing.T) {
	assets, err := fs.Sub(web, "dist")
	if err != nil {
		t.Fatal(err)
	}
	images := &imageFiles{FS: assets}
	server := mygo.FileServer(images)
	get := func(path string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRecorder()
		server.ServeHTTP(r, httptest.NewRequest("GET", path, nil))
		return r
	}
	dir := t.TempDir()
	original := filepath.Join(dir, "新 截图.PNG")
	notImage := filepath.Join(dir, "text.png")
	png, err := fs.ReadFile(assets, "codepaw.png")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(original, png, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(notImage, []byte("<html>wrong</html>"), 0600); err != nil {
		t.Fatal(err)
	}
	link := func(kind, path string, event bool) string {
		t.Helper()
		part := object{"type": "localImage", "path": path}
		item := object{"type": kind, "content": []object{part}}
		var raw []byte
		if event {
			raw, _ = json.Marshal(object{"method": "item/completed", "params": object{"item": item}})
		} else {
			raw, _ = json.Marshal(object{"data": []object{{"items": []object{item}}}})
		}
		var out object
		if err := json.Unmarshal(images.link(raw), &out); err != nil {
			t.Fatal(err)
		}
		var decoded object
		if event {
			decoded = out["params"].(object)["item"].(object)
		} else {
			decoded = out["data"].([]any)[0].(object)["items"].([]any)[0].(object)
		}
		url, _ := decoded["content"].([]any)[0].(object)["url"].(string)
		return url
	}
	if other := link("agentMessage", original, false); other != "" {
		t.Fatal("non-user item registered")
	}
	url := link("userMessage", original, false)
	if !strings.HasPrefix(url, "/_attachments/") || strings.Contains(url, filepath.Base(original)) {
		t.Fatal("wrong attachment URL")
	}
	if again := link("userMessage", original, true); again != url {
		t.Fatal("live and historical URLs differ")
	}
	res := get(url)
	if res.Code != 200 || res.Header().Get("Content-Type") != "image/png" || !bytes.Equal(png, res.Body.Bytes()) {
		t.Fatalf("image response: %d, %s", res.Code, res.Header().Get("Content-Type"))
	}
	if get("/codepaw.png").Code != 200 {
		t.Fatal("app asset broken")
	}
	for _, bad := range []string{"../a.png", `\\server\share\a.png`, "https://test.invalid/a.png", filepath.Join(dir, "bad.svg")} {
		if link("userMessage", bad, false) != "" {
			t.Fatalf("registered %q", bad)
		}
	}
	for _, bad := range []string{"/_attachments/guess.png", link("userMessage", notImage, false), link("userMessage", filepath.Join(dir, "gone.png"), false)} {
		if get(bad).Code != http.StatusNotFound {
			t.Errorf("unexpected image at %q", bad)
		}
	}
}

func TestImageGeneration(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CODEX_HOME", home)
	dir := filepath.Join(home, "generated_images", "thread")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	png, err := fs.ReadFile(web, "dist/codepaw.png")
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "exec-image.png")
	outside := filepath.Join(home, "outside.png")
	fake := filepath.Join(dir, "fake.png")
	for file, data := range map[string][]byte{path: png, outside: png, fake: []byte("invalid")} {
		if err := os.WriteFile(file, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	images := &imageFiles{}
	item := object{"type": "imageGeneration", "id": "image", "status": "completed", "savedPath": path, "result": "inline"}
	turn := object{"id": "turn", "items": []object{item}}
	history := object{"data": []object{turn}}
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil {
		t.Fatal(err)
	}
	url := images.register(resolved)
	if url == "" || images.generatedURL(resolved) != url {
		t.Fatal("resolved generated image could not be opened")
	}
	link := filepath.Join(dir, "linked.png")
	if err := os.Symlink(outside, link); err == nil && images.generatedURL(link) != "" {
		t.Fatal("allowed a generated image link outside generated_images")
	}
	for _, event := range []object{
		history,
		{"method": "item/completed", "params": object{"item": item}},
		{"method": "turn/completed", "params": object{"turn": turn}},
	} {
		raw, _ := json.Marshal(event)
		out := string(images.link(raw))
		if !strings.Contains(out, `"generatedUrl":"`+url+`"`) || strings.Contains(out, "inline") {
			t.Fatalf("missing or duplicated generated image: %s", out)
		}
	}
	for _, file := range []string{"", outside, fake, filepath.Join(dir, "missing.png"), "https://example.invalid/x.png"} {
		item["savedPath"] = file
		item["generatedUrl"] = "/_attachments/forged.png"
		raw, _ := json.Marshal(history)
		out := string(images.link(raw))
		if strings.Contains(out, "generatedUrl") || !strings.Contains(out, "inline") {
			t.Fatalf("didn't preserve inline fallback for %q", file)
		}
	}
}
