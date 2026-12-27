package main

import (
	"os"
	"path/filepath"
	"testing"
)

const profilePath = "WebView2/EBWebView/Default/"

func cacheFixture(t *testing.T, root, name string) string {
	t.Helper()
	path := filepath.Join(root, name)
	mustOK(t, os.MkdirAll(filepath.Dir(path), 0700))
	mustOK(t, os.WriteFile(path, []byte("test"), 0600))
	return path
}

func seedWebViewState(t *testing.T, src string) {
	t.Helper()
	for _, name := range []string{
		profilePath + "Local Storage/leveldb/000001.log", profilePath + "IndexedDB/data/0001.ldb",
		profilePath + "Cache/Cache_Data/f_123", profilePath + "GPUCache/data_0",
		"WebView2/EBWebView/ShaderCache/files", "codex-runtime/1.2.3.4/codex.exe", "Temp/example",
	} {
		cacheFixture(t, src, name)
	}
}

func checkWebViewState(t *testing.T, dst string) {
	t.Helper()
	for _, name := range []string{profilePath + "Local Storage/leveldb/000001.log", profilePath + "IndexedDB/data/0001.ldb"} {
		data, err := os.ReadFile(filepath.Join(dst, name))
		mustOK(t, err)
		if string(data) != "test" {
			t.Fatal("lost profile data", name)
		}
	}
	for _, name := range []string{profilePath + "Cache", profilePath + "GPUCache", "WebView2/EBWebView/ShaderCache", "codex-runtime", "Temp"} {
		if _, err := os.Stat(filepath.Join(dst, name)); !os.IsNotExist(err) {
			t.Fatal("copied disposable cache", name)
		}
	}
}

func TestWorkspaceWebViewUpgrade(t *testing.T) {
	src, dst := t.TempDir(), t.TempDir()
	seedWebViewState(t, src)
	mustOK(t, ensureWebView(dst, src))
	checkWebViewState(t, dst)
	mustOK(t, os.WriteFile(filepath.Join(src, profilePath, "Local Storage/leveldb/000001.log"), []byte("stale"), 0600))
	mustOK(t, ensureWebView(dst, src))
	checkWebViewState(t, dst)
	empty := t.TempDir()
	mustOK(t, ensureWebView(empty, empty))
	if fi, err := os.Stat(filepath.Join(empty, "WebView2")); err != nil || !fi.IsDir() {
		t.Fatal(err)
	}
	blocked := t.TempDir()
	cacheFixture(t, blocked, "WebView2")
	if err := ensureWebView(blocked, src); err == nil {
		t.Fatal("ignored bad target")
	}
}

func TestWorkspaceCachePaths(t *testing.T) {
	const key = "WEBVIEW2_USER_DATA_FOLDER"
	t.Setenv(key, "inherited")
	dir := filepath.Join(t.TempDir(), "缓存 路径")
	mustOK(t, os.Mkdir(dir, 0700))
	mustOK(t, withWebViewFolder(dir, func() {
		if os.Getenv(key) != filepath.Join(dir, "WebView2") {
			t.Fatal("wrong WebView path")
		}
	}))
	if os.Getenv(key) != "inherited" {
		t.Fatal("leaked WebView setting")
	}
	mustOK(t, os.Unsetenv(key))
	mustOK(t, withWebViewFolder(dir, func() {}))
	if _, exists := os.LookupEnv(key); exists {
		t.Fatal("leaked WebView setting")
	}

	old := runtimeWorkspace
	runtimeWorkspace = dir
	t.Cleanup(func() { runtimeWorkspace = old })
	f, err := workspaceTempFile("download-*.msix")
	mustOK(t, err)
	mustOK(t, f.Close())
	tmp, err := workspaceTempDir("import-*")
	mustOK(t, err)
	if root := filepath.Join(dir, "Temp"); filepath.Dir(f.Name()) != root || filepath.Dir(tmp) != root {
		t.Fatal(f.Name(), tmp)
	}
}
