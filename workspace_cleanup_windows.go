package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

type cacheReport struct {
	Bytes   int64 `json:"bytes"`
	Files   int   `json:"files"`
	Skipped int   `json:"skipped"`
}

// The browser keeps preferences, credentials and old drafts alongside caches.
// Descend only into named, disposable subtrees. Never follow directory links.
func browserCachePath(name string) (descend, disposable bool) {
	const web = "WebView2/EBWebView"
	switch name {
	case ".", "WebView2", web, web + "/Default":
		return true, false
	}
	for _, dir := range []string{
		"BrowserMetrics", "GPUPersistentCache", "GrShaderCache", "ShaderCache", "GraphiteDawnCache",
		"Default/Cache", "Default/Code Cache", "Default/GPUCache", "Default/DawnGraphiteCache", "Default/DawnWebGPUCache",
	} {
		if name == web+"/"+dir || strings.HasPrefix(name, web+"/"+dir+"/") {
			return true, true
		}
	}
	return false, false
}

func previousCachePath(name string) (descend, disposable bool) {
	if name == "codex-runtime" {
		return true, false
	}
	if rel, ok := strings.CutPrefix(name, "codex-runtime/"); ok {
		version, file, hasFile := strings.Cut(rel, "/")
		if _, err := packageVersion(version); err != nil {
			return false, false
		}
		return !hasFile, hasFile && slices.Contains(codexFiles, file)
	}
	return browserCachePath(name)
}

// Only consider the previous workspace recorded by a successful move. The
// frontend cannot supply a directory or individual filenames to delete.
func (b *Board) PreviousCache(clear bool) (cacheReport, error) {
	var result cacheReport
	s, err := b.library()
	if err != nil {
		return result, err
	}
	s.moveMu.Lock()
	defer s.moveMu.Unlock()
	p, err := readWorkspacePaths(s.locationFile)
	if err != nil {
		return result, err
	}
	if !filepath.IsAbs(p.Previous) || p.Pending != "" || !strings.EqualFold(p.Current, s.dir) {
		return result, errors.New("没有可清理的原工作目录")
	}
	old, err := filepath.EvalSymlinks(p.Previous)
	if err != nil {
		return result, err
	}
	current, err := filepath.EvalSymlinks(s.dir)
	if err != nil {
		return result, err
	}
	if !workspacePathUnchanged(p.Previous, old) || overlappingWorkspaces(old, current) {
		return result, errors.New("原工作目录已改变，无法安全清理")
	}
	root, err := os.OpenRoot(old)
	if err != nil {
		return result, err
	}
	defer root.Close()
	if fi, e := root.Lstat("codepaw.db"); e != nil || !fi.Mode().IsRegular() {
		return result, errors.New("无法识别原工作目录，已停止清理")
	}
	err = fs.WalkDir(root.FS(), ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			if name == "." {
				return err
			}
			result.Skipped++
			return nil
		}
		descend, disposable := previousCachePath(name)
		if d.IsDir() {
			if !descend {
				return fs.SkipDir
			}
			return nil
		}
		if !disposable || !d.Type().IsRegular() {
			return nil
		}
		info, err := d.Info()
		if err != nil || !info.Mode().IsRegular() || clear && root.Remove(name) != nil {
			result.Skipped++
			return nil
		}
		result.Bytes += info.Size()
		result.Files++
		return nil
	})
	return result, err
}
