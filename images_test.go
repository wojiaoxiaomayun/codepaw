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
