package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// Only structured attachments and generated images get a local app URL. The
// webview cannot pass an arbitrary disk path or request a remote image.
type imageFiles struct {
	fs.FS
	paths sync.Map
}

const attachmentDir = "_attachments/"

var imageTypes = map[string]string{
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
	".gif": "image/gif", ".webp": "image/webp",
}

func (a *imageFiles) register(path string) string {
	path = filepath.FromSlash(path)
	ext := strings.ToLower(filepath.Ext(path))
	if !filepath.IsAbs(path) || strings.HasPrefix(path, `\\`) || strings.HasPrefix(path, "//") ||
		strings.Contains(strings.TrimPrefix(path, filepath.VolumeName(path)), ":") || imageTypes[ext] == "" {
		return ""
	}
	name := fmt.Sprintf("%s%x%s", attachmentDir, sha256.Sum256([]byte(path)), ext)
	a.paths.Store(name, path)
	return "/" + name
}

// Serve the original file on demand so large images don't inflate the JSON
// response or have to be read before the user scrolls to the message.
func (a *imageFiles) Open(name string) (fs.File, error) {
	if !strings.HasPrefix(name, attachmentDir) {
		return a.FS.Open(name)
	}
	raw, ok := a.paths.Load(name)
	if !ok {
		return nil, fs.ErrNotExist
	}
	path := raw.(string)
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		return nil, fs.ErrNotExist
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, fs.ErrNotExist
	}
	var head [512]byte
	n, _ := file.ReadAt(head[:], 0)
	if http.DetectContentType(head[:n]) != imageTypes[filepath.Ext(name)] {
		file.Close()
		return nil, fs.ErrNotExist
	}
	return file, nil
}

// Codex normally returns both a local file and its full base64 payload.
// Prefer the file after validating it, keeping the inline fallback for
// histories with missing files or images from a different computer.
func (a *imageFiles) generatedURL(path string) string {
	if path == "" {
		return ""
	}
	// Windows may expand an 8.3 name in CODEX_HOME while resolving the file.
	// Resolve only the trusted home here, so a link under generated_images
	// cannot redirect the allowed root outside the image directory.
	home := codexHome()
	realHome, err := filepath.EvalSymlinks(home)
	if err != nil {
		return ""
	}
	inside := func(base, file string) bool {
		rel, err := filepath.Rel(filepath.Join(base, "generated_images"), file)
		return err == nil && filepath.IsLocal(rel)
	}
	path = filepath.Clean(strings.TrimPrefix(path, `\\?\`))
	if !inside(home, path) && !inside(realHome, path) {
		return ""
	}
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil || !inside(realHome, resolved) {
		return ""
	}
	url := a.register(resolved)
	if url == "" {
		return ""
	}
	f, err := a.Open(strings.TrimPrefix(url, "/"))
	if err != nil {
		return ""
	}
	f.Close()
	return url
}

// Add display URLs only to the copy going to the board. Never interpret
// filenames in free text, tool output or assistant messages as local images.
func (a *imageFiles) link(raw []byte) []byte {
	if !bytes.Contains(raw, []byte(`"localImage"`)) && !bytes.Contains(raw, []byte(`"imageGeneration"`)) {
		return raw
	}
	var payload object
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if dec.Decode(&payload) != nil {
		return raw
	}
	changed := false
	attach := func(value any) {
		item, _ := value.(object)
		if item["type"] == "imageGeneration" {
			path, _ := item["savedPath"].(string)
			delete(item, "generatedUrl")
			if url := a.generatedURL(path); url != "" {
				item["generatedUrl"] = url
				delete(item, "result")
			}
			changed = true
			return
		}
		if item["type"] != "userMessage" {
			return
		}
		parts, _ := item["content"].([]any)
		for _, v := range parts {
			part, _ := v.(object)
			if part["type"] == "localImage" {
				path, _ := part["path"].(string)
				part["url"] = a.register(path)
				changed = true
			}
		}
	}
	attachTurn := func(v any) {
		turn, _ := v.(object)
		items, _ := turn["items"].([]any)
		for _, item := range items {
			attach(item)
		}
	}
	turns, _ := payload["data"].([]any)
	for _, turn := range turns {
		attachTurn(turn)
	}
	params, _ := payload["params"].(object)
	switch payload["method"] {
	case "item/started", "item/completed":
		attach(params["item"])
	case "turn/completed":
		attachTurn(params["turn"])
	}
	if !changed {
		return raw
	}
	out, err := json.Marshal(payload)
	if err != nil {
		return raw
	}
	return out
}
