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

// Only structured user attachments from Codex get a local app URL. The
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

// Add display URLs only to the copy going to the board. Never interpret
// filenames in free text, tool output or assistant messages as local images.
func (a *imageFiles) link(raw []byte) []byte {
	if !bytes.Contains(raw, []byte(`"localImage"`)) {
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
	turns, _ := payload["data"].([]any)
	for _, v := range turns {
		turn, _ := v.(object)
		items, _ := turn["items"].([]any)
		for _, item := range items {
			attach(item)
		}
	}
	if payload["method"] == "item/started" || payload["method"] == "item/completed" {
		params, _ := payload["params"].(object)
		attach(params["item"])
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
