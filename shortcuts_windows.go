package main

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"

	"golang.org/x/sys/windows"
)

// The shell caches icons by location. Give each color and artwork revision its
// own stable path so a desktop shortcut also works while the board is closed.
func cacheIcon(root, key string) (string, error) {
	icon, err := themeAsset(key, ".ico")
	if err != nil {
		return "", err
	}
	dir := filepath.Join(root, displayName, "Icons")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return "", err
	}
	sum := sha256.Sum256(icon)
	path := filepath.Join(dir, fmt.Sprintf("%s-%x.ico", key, sum[:6]))
	if current, err := os.ReadFile(path); err == nil && bytes.Equal(current, icon) {
		return path, nil
	}
	temp, err := os.CreateTemp(dir, "icon-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(temp.Name())
	_, err = temp.Write(icon)
	if err := errors.Join(err, temp.Close()); err != nil {
		return "", err
	}
	return path, os.Rename(temp.Name(), path)
}

// SyncShortcuts never pins an app. Only an explicit create request may add a
// desktop shortcut. All paths come from the OS, never from the webview.
func (b *Board) SyncShortcuts(key string, create bool) (bool, error) {
	exe, err := os.Executable()
	if err != nil {
		return false, err
	}
	root, err := os.UserCacheDir()
	if err != nil {
		return false, err
	}
	icon, err := cacheIcon(root, key)
	if err != nil {
		return false, err
	}
	desktop, err := windows.KnownFolderPath(windows.FOLDERID_Desktop, 0)
	if err != nil {
		return false, err
	}
	var taskbar string
	if pinned, err := windows.KnownFolderPath(windows.FOLDERID_UserPinned, 0); err == nil {
		taskbar = filepath.Join(pinned, "TaskBar")
	}
	return syncLinks(desktop, taskbar, exe, icon, create)
}

func initShell() error {
	err := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED)
	if err == syscall.Errno(windows.S_FALSE) {
		return nil // Already initialized on this thread. Still balance CoUninitialize.
	}
	return err
}

// Shell links expand DOS 8.3 names (e.g. RUNNER~1) when saving a target.
// Expand only our own paths, never resolve arbitrary targets found on the desktop.
func longShellPath(path string) string {
	if !strings.Contains(path, "~") {
		return path
	}
	buf := make([]uint16, 32768)
	n, err := windows.GetLongPathName(windows.StringToUTF16Ptr(path), &buf[0], uint32(len(buf)))
	if err != nil || n == 0 || n >= uint32(len(buf)) {
		return path
	}
	return windows.UTF16ToString(buf[:n])
}

func syncLinks(desktop, taskbar, exe, icon string, create bool) (bool, error) {
	exe, icon = longShellPath(exe), longShellPath(icon)
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := initShell(); err != nil {
		return false, err
	}
	defer windows.CoUninitialize()

	// A pinned shortcut may not exist or may be managed by the shell.
	if taskbar != "" {
		_, _ = updateLinks(taskbar, exe, icon)
	}
	found, err := updateLinks(desktop, exe, icon)
	if err != nil || found || !create {
		return found, err
	}
	path := filepath.Join(desktop, displayName+".lnk")
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		return false, errors.New("桌面已有同名文件，请先为它重命名")
	}
	link, err := newLink()
	if err != nil {
		return false, err
	}
	defer link.close()
	if err := link.setString(slSetPath, exe); err != nil {
		return false, err
	}
	if err := link.setString(slSetWorkingDirectory, filepath.Dir(exe)); err != nil {
		return false, err
	}
	if err := link.setIcon(icon); err != nil {
		return false, err
	}
	// Publish without overwriting a file that appeared while saving.
	tmp, err := os.CreateTemp(desktop, ".codepaw-*.lnk")
	if err != nil {
		return false, err
	}
	defer os.Remove(tmp.Name())
	if err := tmp.Close(); err != nil {
		return false, err
	}
	if err := link.save(tmp.Name()); err != nil {
		return false, err
	}
	if err := windows.MoveFile(windows.StringToUTF16Ptr(tmp.Name()), windows.StringToUTF16Ptr(path)); err != nil {
		return false, err
	}
	notifyShell(path, shcneCreate)
	return true, nil
}

func updateLinks(dir, exe, icon string) (bool, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return false, err
	}
	found := false
	var firstErr error
	for _, file := range entries {
		if !file.Type().IsRegular() || !strings.EqualFold(filepath.Ext(file.Name()), ".lnk") {
			continue
		}
		link, err := newLink()
		if err != nil {
			return found, err
		}
		path := filepath.Join(dir, file.Name())
		match, err := link.update(path, exe, icon)
		link.close()
		found = found || match
		if err != nil && firstErr == nil {
			firstErr = err
		}
	}
	return found, firstErr
}

func (l shellLink) update(path, exe, icon string) (bool, error) {
	if l.load(path) != nil {
		return false, nil // Ignore unreadable or nonstandard shortcuts.
	}
	target, err := l.target()
	if err != nil || !strings.EqualFold(filepath.Clean(target), filepath.Clean(exe)) {
		return false, nil
	}
	if current, index, err := l.icon(); err == nil && index == 0 && strings.EqualFold(current, icon) {
		return true, nil
	}
	if err := l.setIcon(icon); err != nil {
		return true, err
	}
	if err := l.save(path); err != nil {
		return true, err
	}
	notifyShell(path, shcneUpdateItem)
	return true, nil
}
