package main

import (
	"fmt"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// IShellLinkW and IPersistFile keep the existing arguments, working directory
// and shell properties intact when changing only the icon.
var (
	coCreateInstance  = windows.NewLazySystemDLL("ole32.dll").NewProc("CoCreateInstance")
	shChangeNotify    = windows.NewLazySystemDLL("shell32.dll").NewProc("SHChangeNotify")
	clsidShellLink, _ = windows.GUIDFromString("{00021401-0000-0000-C000-000000000046}")
	iidShellLink, _   = windows.GUIDFromString("{000214F9-0000-0000-C000-000000000046}")
	iidPersistFile, _ = windows.GUIDFromString("{0000010B-0000-0000-C000-000000000046}")
)

const (
	queryInterface        = 0
	release               = 2
	slGetPath             = 3
	slSetWorkingDirectory = 9
	slGetIconLocation     = 16
	slSetIconLocation     = 17
	slSetPath             = 20
	pfLoad                = 5
	pfSave                = 6

	shcneCreate     = 0x2
	shcneUpdateItem = 0x2000
)

func notifyShell(path string, event uintptr) {
	const pathWFlushNoWait = 0x0005 | 0x2000
	shChangeNotify.Call(event, pathWFlushNoWait, uintptr(unsafe.Pointer(windows.StringToUTF16Ptr(path))), 0)
}

type comObject struct{ methods *[21]uintptr }

//go:uintptrescapes
func (o *comObject) call(method int, args ...uintptr) error {
	hr, _, _ := syscall.SyscallN(o.methods[method], append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)...)
	if int32(hr) < 0 {
		return fmt.Errorf("Windows 快捷方式操作失败 (0x%08X)", uint32(hr))
	}
	return nil
}

type shellLink struct{ shell, file *comObject }

func newLink() (shellLink, error) {
	var link shellLink
	const inProcServer = 1
	hr, _, _ := coCreateInstance.Call(uintptr(unsafe.Pointer(&clsidShellLink)), 0, inProcServer,
		uintptr(unsafe.Pointer(&iidShellLink)), uintptr(unsafe.Pointer(&link.shell)))
	if int32(hr) < 0 {
		return link, fmt.Errorf("无法初始化 Windows 快捷方式 (0x%08X)", uint32(hr))
	}
	err := link.shell.call(queryInterface, uintptr(unsafe.Pointer(&iidPersistFile)), uintptr(unsafe.Pointer(&link.file)))
	if err != nil {
		_ = link.shell.call(release)
	}
	return link, err
}

func (l shellLink) close() {
	_ = l.file.call(release)
	_ = l.shell.call(release)
}

func (l shellLink) load(path string) error {
	return l.file.call(pfLoad, uintptr(unsafe.Pointer(windows.StringToUTF16Ptr(path))), 0)
}

func (l shellLink) save(path string) error {
	return l.file.call(pfSave, uintptr(unsafe.Pointer(windows.StringToUTF16Ptr(path))), 1)
}

func (l shellLink) setString(method int, value string) error {
	return l.shell.call(method, uintptr(unsafe.Pointer(windows.StringToUTF16Ptr(value))))
}

func (l shellLink) target() (string, error) {
	const rawPath = 4 // Read without resolving or launching the target.
	buf := make([]uint16, 32768)
	err := l.shell.call(slGetPath, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)), 0, rawPath)
	return windows.UTF16ToString(buf), err
}

func (l shellLink) icon() (string, int32, error) {
	buf := make([]uint16, 32768)
	var index int32
	err := l.shell.call(slGetIconLocation, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)), uintptr(unsafe.Pointer(&index)))
	return windows.UTF16ToString(buf), index, err
}

func (l shellLink) setIcon(path string) error {
	return l.shell.call(slSetIconLocation, uintptr(unsafe.Pointer(windows.StringToUTF16Ptr(path))), 0)
}
