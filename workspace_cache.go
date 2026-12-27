package main

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

// Set once before the first window. A pending move must never redirect a
// running process's downloads or the helpers used by its app-server.
var runtimeWorkspace string

func workspaceTempDir(pattern string) (string, error) {
	root, err := tempRoot()
	if err != nil {
		return "", err
	}
	return os.MkdirTemp(root, pattern)
}

func workspaceTempFile(pattern string) (*os.File, error) {
	root, err := tempRoot()
	if err != nil {
		return nil, err
	}
	return os.CreateTemp(root, pattern)
}

func tempRoot() (string, error) {
	// Standalone operations without a running board use the system temp path.
	if runtimeWorkspace == "" {
		return "", nil
	}
	dir := filepath.Join(runtimeWorkspace, "Temp")
	return dir, os.MkdirAll(dir, 0700)
}

// CodePaw persists its UI preferences in localStorage and older drafts in
// IndexedDB. Only carry those stores over, never Chromium caches, crash data,
// or previously extracted executables. The destination is private staging.
func copyWebViewState(from, stage string) error {
	src := filepath.Join(from, "WebView2")
	fi, err := os.Lstat(src)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if !fi.IsDir() {
		return fmt.Errorf("WebView2 目录无效 · %s", src)
	}
	root, err := os.OpenRoot(src)
	if err != nil {
		return err
	}
	defer root.Close()
	// The browser subprocess outlives the host during a restart. Its exclusive
	// handle protects the entire profile, even when the DB files are readable.
	lock, err := root.Open("EBWebView/lockfile")
	if err == nil {
		defer lock.Close()
	} else if !os.IsNotExist(err) {
		return err
	}
	for _, name := range []string{"Local Storage", "IndexedDB"} {
		rel := filepath.Join("EBWebView", "Default", name)
		fi, err := root.Lstat(rel)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return err
		}
		if !fi.IsDir() {
			return fmt.Errorf("WebView2 数据目录无效 · %s", rel)
		}
		store, err := root.OpenRoot(rel)
		if err != nil {
			return err
		}
		dest := filepath.Join(stage, "WebView2", rel)
		err = os.CopyFS(dest, struct{ fs.FS }{store.FS()})
		store.Close()
		if err != nil {
			return err
		}
	}
	return os.MkdirAll(filepath.Join(stage, "WebView2"), 0700)
}

func stageWebView(from, stage string) error {
	// The last browser process may still be releasing LevelDB handles
	// immediately after Relaunch. Keep the original intact on any error.
	deadline := time.Now().Add(8 * time.Second)
	for {
		err := copyWebViewState(from, stage)
		if err == nil {
			return nil
		}
		if !workspaceFileBusy(err) || time.Now().After(deadline) {
			return fmt.Errorf("复制 WebView2 本地数据失败 · %w", err)
		}
		if err = os.RemoveAll(filepath.Join(stage, "WebView2")); err != nil {
			return err
		}
		time.Sleep(150 * time.Millisecond)
	}
}

// Older builds moved the database but left the WebView at its original
// location. Seed a missing profile once, without overwriting another window.
func ensureWebView(current, legacy string) error {
	dest := filepath.Join(current, "WebView2")
	if fi, err := os.Lstat(dest); err == nil {
		if !fi.IsDir() {
			return fmt.Errorf("WebView2 目录无效 · %s", dest)
		}
		return nil
	} else if !os.IsNotExist(err) {
		return err
	}
	if strings.EqualFold(current, legacy) {
		return os.MkdirAll(dest, 0700)
	}
	stage, err := os.MkdirTemp(current, ".webview-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	if err = stageWebView(legacy, stage); err != nil {
		return err
	}
	profile := filepath.Join(stage, "WebView2")
	if err = os.MkdirAll(profile, 0700); err != nil {
		return err
	}
	if err = publishWorkspaceEntry(profile, dest); err != nil {
		if fi, e := os.Lstat(dest); e == nil && fi.IsDir() {
			return nil
		}
	}
	return err
}

// MyGo resolves the WebView2 environment when creating the first window.
// Restore the process environment before terminals and tools can inherit it.
func withWebViewFolder(workspace string, create func()) error {
	const key = "WEBVIEW2_USER_DATA_FOLDER"
	old, exists := os.LookupEnv(key)
	if err := os.Setenv(key, filepath.Join(workspace, "WebView2")); err != nil {
		return err
	}
	if exists {
		defer os.Setenv(key, old)
	} else {
		defer os.Unsetenv(key)
	}
	create()
	return nil
}

func (b *Board) openMainWindow(opts mygo.WindowOptions) (*mygo.Window, error) {
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	runtimeWorkspace = s.dir
	if runtime.GOOS != "windows" {
		return mygo.NewWindow(opts), nil
	}
	legacy, err := mygo.App.Path(mygo.PathCache)
	if err != nil {
		return nil, err
	}
	if err = ensureWebView(s.dir, legacy); err != nil {
		return nil, err
	}
	var w *mygo.Window
	err = withWebViewFolder(s.dir, func() { w = mygo.NewWindow(opts) })
	return w, err
}
