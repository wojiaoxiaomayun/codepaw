package main

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

func mustOK(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestThemeAssets(t *testing.T) {
	root := t.TempDir()
	seen := map[string]bool{}
	for _, color := range []string{"lime", "mint", "sky", "indigo", "violet", "rose", "coral", "amber"} {
		for _, mode := range []string{"dark", "light"} {
			key := color + "-" + mode
			img, err := themeAsset(key, ".png")
			mustOK(t, err)
			if seen[string(img)] {
				t.Fatalf("duplicate artwork %s", key)
			}
			seen[string(img)] = true
			path, err := cacheIcon(root, key)
			mustOK(t, err)
			if filepath.Dir(path) != filepath.Join(root, "CodePaw", "Icons") {
				t.Fatalf("unexpected icon cache path %q", path)
			}
			data, err := os.ReadFile(path)
			mustOK(t, err)
			if len(data) < 6 || binary.LittleEndian.Uint16(data[4:6]) != 10 {
				t.Fatalf("missing icon sizes for %s", key)
			}
		}
	}
	for _, bad := range []string{"", "../board", `..\board`, "unknown", "violet-dark.png"} {
		if _, err := cacheIcon(root, bad); err == nil {
			t.Fatal("allowed invalid icon key", bad)
		}
	}
}

func TestThemeShortcuts(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	mustOK(t, initShell())
	defer windows.CoUninitialize()

	root, desktop, taskbar := t.TempDir(), t.TempDir(), t.TempDir()
	exe, err := os.Executable()
	mustOK(t, err)
	first, err := cacheIcon(root, "violet-dark")
	mustOK(t, err)
	second, err := cacheIcon(root, "amber-light")
	mustOK(t, err)

	sync := func(icon string, create, want bool) {
		t.Helper()
		found, err := syncLinks(desktop, taskbar, exe, icon, create)
		mustOK(t, err)
		if want != found {
			t.Fatalf("desktop found: got %v, want %v", found, want)
		}
	}
	const getArguments, setArguments = 10, 11
	sameFile := func(a, b string) bool {
		t.Helper()
		left, err := os.Stat(a)
		mustOK(t, err)
		right, err := os.Stat(b)
		mustOK(t, err)
		return os.SameFile(left, right)
	}
	check := func(path, want, args string) {
		t.Helper()
		link, err := newLink()
		mustOK(t, err)
		defer link.close()
		mustOK(t, link.load(path))
		target, err := link.target()
		mustOK(t, err)
		icon, index, err := link.icon()
		mustOK(t, err)
		buf := make([]uint16, 260)
		mustOK(t, link.shell.call(getArguments, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf))))
		if !sameFile(target, exe) || !sameFile(icon, want) || index != 0 || windows.UTF16ToString(buf) != args {
			t.Fatalf("unexpected link %s: target=%q icon=%q,%d args=%q", path, target, icon, index, windows.UTF16ToString(buf))
		}
	}

	sync(first, false, false)
	path := filepath.Join(desktop, "CodePaw.lnk")
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Fatal("sync should not create a shortcut")
	}
	other := filepath.Join(root, "Codex.exe")
	mustOK(t, os.WriteFile(other, nil, 0600))
	_, err = syncLinks(desktop, "", other, first, true)
	mustOK(t, err)
	before, err := os.ReadFile(path)
	mustOK(t, err)
	if _, err := syncLinks(desktop, taskbar, exe, second, true); err == nil {
		t.Fatal("must refuse a name collision")
	}
	unrelated := filepath.Join(desktop, "Codex（代理启动）.lnk")
	mustOK(t, os.Rename(path, unrelated))
	sync(first, true, true)
	check(path, first, "")
	renamed := filepath.Join(desktop, "面板.lnk")
	mustOK(t, os.Rename(path, renamed))
	pin := filepath.Join(taskbar, "CodePaw.lnk")
	link, err := newLink()
	mustOK(t, err)
	mustOK(t, link.load(renamed))
	mustOK(t, link.setString(setArguments, "--custom"))
	mustOK(t, link.save(pin))
	link.close()

	sync(second, true, true)
	sync(second, false, true)
	check(renamed, second, "")
	check(pin, second, "--custom")
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Fatal("duplicate desktop link")
	}
	after, err := os.ReadFile(unrelated)
	mustOK(t, err)
	if !bytes.Equal(before, after) {
		t.Fatal("unrelated shortcut modified")
	}
}
