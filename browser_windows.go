package main

import (
	"errors"
	"os/exec"
	"path/filepath"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

var assocQueryString = windows.NewLazySystemDLL("shlwapi.dll").NewProc("AssocQueryStringW")

// Windows can associate .html with a source editor. Resolve the user's web
// browser instead and give it the local URL as one argument, without a shell.
func defaultBrowser() (string, error) {
	const (
		assocIsProtocol = 0x1000
		assocExecutable = 2
	)
	var buf [32768]uint16
	for _, scheme := range []string{"https", "http"} {
		protocol, _ := windows.UTF16PtrFromString(scheme)
		n := uint32(len(buf))
		hr, _, _ := assocQueryString.Call(
			assocIsProtocol, assocExecutable, uintptr(unsafe.Pointer(protocol)), 0,
			uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&n)),
		)
		if hr != 0 {
			continue
		}
		exe := windows.UTF16ToString(buf[:n])
		if filepath.IsAbs(exe) && strings.EqualFold(filepath.Ext(exe), ".exe") && !strings.EqualFold(filepath.Base(exe), "OpenWith.exe") {
			return exe, nil
		}
	}
	return "", errors.New("请在 Windows 设置中选择默认浏览器")
}

func openHTML(uri string) error {
	browser, err := defaultBrowser()
	if err != nil {
		return err
	}
	cmd := exec.Command(browser, uri)
	cmd.Dir = filepath.Dir(browser)
	if err := cmd.Start(); err != nil {
		return errors.New("无法启动默认浏览器，请检查 Windows 默认应用设置")
	}
	return cmd.Process.Release()
}
