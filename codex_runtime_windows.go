package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"
)

// WindowsApps permits reading these files but may deny direct execution.
// The desktop app normally stages them in its own bin directory on launch.
// Pin the package for this CodePaw process so an update can't switch a live
// session to a different set of helpers halfway through a task.
var desktopRuntime struct {
	sync.Mutex
	path string
}

func desktopCodex(cached string) (string, error) {
	desktopRuntime.Lock()
	defer desktopRuntime.Unlock()
	if path := desktopRuntime.path; path != "" {
		if _, err := os.Stat(path); err == nil {
			return path, nil
		}
	}
	pkg, err := installedCodex(context.Background())
	if err != nil || pkg.Version == "" {
		if cached != "" {
			return cached, nil
		}
		return "", errors.New("找不到 Codex，请安装 Codex 桌面版或将 codex.exe 加入 PATH")
	}
	root, err := codexRuntimeDir()
	if err != nil {
		return "", err
	}
	path, err := pkg.runtime(cached, root)
	if err != nil {
		if cached == "" {
			return "", err
		}
		// A failed copy must not take the existing CLI offline.
		path = cached
	} else if path != cached {
		pkg.cleanupRuntime(root)
	}
	desktopRuntime.path = path
	return path, nil
}

func codexRuntimeDir() (string, error) {
	dir, err := os.UserCacheDir()
	if err != nil || !filepath.IsAbs(dir) {
		return "", errors.New("无法定位 Codex 运行目录")
	}
	return filepath.Join(dir, displayName, "codex-runtime"), nil
}

// Prepare the next CodePaw launch without replacing a running app-server,
// deleting its helpers, changing its proxy, or starting the desktop app.
func (pkg codexPackage) prepareNextRuntime() error {
	desktopRuntime.Lock()
	defer desktopRuntime.Unlock()
	if desktopRuntime.path == "" {
		return nil // An independent CLI has its own update channel.
	}
	root, err := codexRuntimeDir()
	if err != nil {
		return err
	}
	_, err = pkg.runtime("", root)
	return err
}

var codexFiles = []string{"codex.exe", "codex-command-runner.exe", "codex-windows-sandbox-setup.exe", "codex-code-mode-host.exe"}

func (pkg codexPackage) runtime(cached, root string) (string, error) {
	src := filepath.Join(pkg.InstallLocation, "app", "resources")
	target := filepath.Join(root, pkg.Version)
	// Older desktop packages used different helper sets. Preserve their
	// working CLI rather than requiring a newer layout just to connect.
	if cached != "" {
		for _, name := range codexFiles {
			if _, err := os.Stat(filepath.Join(src, name)); err != nil {
				return cached, nil
			}
		}
	}
	matches := func(dir string) bool {
		for _, name := range codexFiles {
			a, err := os.Stat(filepath.Join(src, name))
			if err != nil {
				return false
			}
			b, err := os.Lstat(filepath.Join(dir, name))
			if err != nil || !b.Mode().IsRegular() || a.Size() != b.Size() || !a.ModTime().Equal(b.ModTime()) {
				return false
			}
		}
		return true
	}
	if cached != "" && matches(filepath.Dir(cached)) {
		return cached, nil
	}
	cli := filepath.Join(target, "codex.exe")
	if matches(target) {
		return cli, nil
	}
	if err := os.MkdirAll(root, 0700); err != nil {
		return "", err
	}
	stage, err := os.MkdirTemp(root, ".stage-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)
	for _, name := range codexFiles {
		if err := copyCodexFile(filepath.Join(src, name), filepath.Join(stage, name)); err != nil {
			return "", fmt.Errorf("无法准备命令行组件 %s，请检查磁盘空间和文件权限：%w", name, err)
		}
	}
	// Publish the entire set together. Another window may have won the race.
	if err := os.Rename(stage, target); err != nil && !matches(target) {
		return "", err
	}
	return cli, nil
}

func (pkg codexPackage) cleanupRuntime(root string) {
	// Reclaim only our known files in previous version directories. Leave a
	// running copy and any unrelated files alone.
	dirs, _ := os.ReadDir(root)
	for _, dir := range dirs {
		if !dir.IsDir() || !(codexRelease{Current: dir.Name(), Latest: pkg.Version}).newer() {
			continue
		}
		old := filepath.Join(root, dir.Name())
		if os.Remove(filepath.Join(old, "codex.exe")) != nil {
			continue
		}
		for _, name := range codexFiles[1:] {
			_ = os.Remove(filepath.Join(old, name))
		}
		_ = os.Remove(old)
	}
}

func copyCodexFile(src, dest string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	info, err := in.Stat()
	if err != nil {
		return err
	}
	out, err := os.OpenFile(dest, os.O_EXCL|os.O_CREATE|os.O_WRONLY, 0700)
	if err != nil {
		return err
	}
	n, err := io.Copy(out, in)
	if closeErr := out.Close(); err != nil || closeErr != nil || n != info.Size() {
		return errors.New("写入不完整")
	}
	return os.Chtimes(dest, info.ModTime(), info.ModTime())
}
