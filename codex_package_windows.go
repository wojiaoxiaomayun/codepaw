package main

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const codexFamily = "OpenAI.Codex_2p2nqsd0c76g0"

var (
	getPackagesByFamily = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetPackagesByPackageFamily")
	getPackagePath      = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetPackagePathByFullName")
	getPackageOrigin    = windows.NewLazySystemDLL("kernelbase.dll").NewProc("GetStagedPackageOrigin")
)

// Query the current user's registration directly. Starting PowerShell and
// loading Appx can take tens of seconds, especially during desktop startup.
// These APIs return a Win32 error code directly, not via GetLastError.
func installedCodex(ctx context.Context) (codexPackage, error) {
	if err := ctx.Err(); err != nil {
		return codexPackage{}, err
	}
	for _, proc := range []*windows.LazyProc{getPackagesByFamily, getPackagePath, getPackageOrigin} {
		if err := proc.Find(); err != nil {
			return codexPackage{}, errors.New("Windows 不支持读取应用包信息，请通过 Microsoft Store 检查")
		}
	}
	family, err := windows.UTF16PtrFromString(codexFamily)
	if err != nil {
		return codexPackage{}, err
	}
	var count, size uint32
	rc, _, _ := getPackagesByFamily.Call(uintptr(unsafe.Pointer(family)), uintptr(unsafe.Pointer(&count)),
		0, uintptr(unsafe.Pointer(&size)), 0)
	if rc == 0 && count == 0 {
		return codexPackage{}, nil
	}
	if rc != uintptr(windows.ERROR_INSUFFICIENT_BUFFER) || count == 0 || size == 0 {
		return codexPackage{}, fmt.Errorf("读取 Codex 应用包列表失败（Windows %d）", rc)
	}
	names := make([]*uint16, count)
	buf := make([]uint16, size)
	rc, _, _ = getPackagesByFamily.Call(uintptr(unsafe.Pointer(family)), uintptr(unsafe.Pointer(&count)),
		uintptr(unsafe.Pointer(&names[0])), uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&buf[0])))
	if rc != 0 {
		return codexPackage{}, fmt.Errorf("读取 Codex 应用包列表失败（Windows %d）", rc)
	}
	var fullName *uint16
	var version string
	for _, name := range names[:count] {
		v := codexDesktopVersion(windows.UTF16PtrToString(name))
		if v != "" && (version == "" || (codexRelease{Current: version, Latest: v}).newer()) {
			fullName, version = name, v
		}
	}
	if fullName == nil {
		return codexPackage{}, errors.New("当前安装的 Codex 不含 Windows x64 主程序，请通过 Microsoft Store 检查")
	}
	const packageOriginStore = 3 // PackageOrigin_Store in appmodel.h
	var origin uint32
	rc, _, _ = getPackageOrigin.Call(uintptr(unsafe.Pointer(fullName)), uintptr(unsafe.Pointer(&origin)))
	if rc != 0 {
		return codexPackage{}, fmt.Errorf("读取 Codex 安装来源失败（Windows %d）", rc)
	}
	if origin != packageOriginStore {
		return codexPackage{}, errors.New("此 Codex 安装来源不支持应用内更新，请通过原安装渠道更新")
	}
	path := make([]uint16, 32768)
	length := uint32(len(path))
	rc, _, _ = getPackagePath.Call(uintptr(unsafe.Pointer(fullName)), uintptr(unsafe.Pointer(&length)), uintptr(unsafe.Pointer(&path[0])))
	if rc != 0 {
		return codexPackage{}, fmt.Errorf("读取 Codex 安装目录失败（Windows %d）", rc)
	}
	dir := windows.UTF16ToString(path[:length])
	if !filepath.IsAbs(dir) {
		return codexPackage{}, errors.New("Windows 返回的 Codex 安装目录无效")
	}
	return codexPackage{Version: version, InstallLocation: dir}, ctx.Err()
}

// Full names contain name, version, architecture, resource ID and publisher ID.
// Only the main package has an empty resource ID.
func codexDesktopVersion(fullName string) string {
	fields := strings.Split(fullName, "_")
	if len(fields) != 5 || !strings.EqualFold(fields[0]+"_"+fields[4], codexFamily) ||
		!strings.EqualFold(fields[2], "x64") || fields[3] != "" {
		return ""
	}
	if _, err := packageVersion(fields[1]); err != nil {
		return ""
	}
	return fields[1]
}

type codexProcess struct {
	pid, parent uint32
	born        int64
}

// Group Chromium helpers under their application instance. A detached
// background process still counts, even if it has no visible window.
func codexRoots(processes []codexProcess) []codexProcess {
	seen := make(map[uint32]int64, len(processes))
	for _, p := range processes {
		seen[p.pid] = p.born
	}
	var roots []codexProcess
	for _, p := range processes {
		if born, ok := seen[p.parent]; !ok || born > p.born {
			roots = append(roots, p)
		}
	}
	return roots
}

// Neither the packaged CLI in app/resources nor CodePaw's own copy is a
// desktop application. Check the full image path again on the shutdown handle.
func (pkg codexPackage) desktopImage(process windows.Handle, buf []uint16) bool {
	length := uint32(len(buf))
	if windows.QueryFullProcessImageName(process, 0, &buf[0], &length) != nil {
		return false
	}
	path := windows.UTF16ToString(buf[:length])
	return strings.EqualFold(path, filepath.Join(pkg.InstallLocation, "app", "ChatGPT.exe")) ||
		strings.EqualFold(path, filepath.Join(pkg.InstallLocation, "app", "Codex.exe"))
}

func (pkg codexPackage) desktopProcesses() ([]codexProcess, error) {
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, fmt.Errorf("无法检查 Codex 进程：%w", err)
	}
	defer windows.CloseHandle(snapshot)
	var session uint32
	if err := windows.ProcessIdToSessionId(windows.GetCurrentProcessId(), &session); err != nil {
		return nil, fmt.Errorf("无法检查当前 Windows 会话：%w", err)
	}
	var processes []codexProcess
	buf := make([]uint16, 32768)
	var entry windows.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))
	for err = windows.Process32First(snapshot, &entry); err == nil; err = windows.Process32Next(snapshot, &entry) {
		name := windows.UTF16ToString(entry.ExeFile[:])
		if !strings.EqualFold(name, "ChatGPT.exe") && !strings.EqualFold(name, "Codex.exe") {
			continue
		}
		process, openErr := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, entry.ProcessID)
		if openErr != nil {
			continue
		}
		desktop := pkg.desktopImage(process, buf)
		born, birthErr := processBirth(process)
		windows.CloseHandle(process)
		if !desktop {
			continue
		}
		var ownerSession uint32
		if birthErr != nil || windows.ProcessIdToSessionId(entry.ProcessID, &ownerSession) != nil {
			return nil, errors.New("无法确认 ChatGPT 进程信息，请重试")
		}
		if ownerSession != session {
			return nil, errors.New("其他 Windows 会话正在使用 ChatGPT，请先在对应会话中退出")
		}
		processes = append(processes, codexProcess{pid: entry.ProcessID, parent: entry.ParentProcessID, born: born})
	}
	if err != windows.ERROR_NO_MORE_FILES {
		return nil, fmt.Errorf("无法检查 Codex 进程：%w", err)
	}
	return processes, nil
}

// Stop only the instances and helpers from the final approved snapshot.
// Keep the verified handles open so a recycled PID can never redirect a stop.
// AppX must find the app already closed or it can restart it without its proxy.
func (pkg codexPackage) closeDesktop(ctx context.Context, approved []codexProcess) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	// Stop the parents first so they cannot replace exiting Chromium helpers.
	ordered := codexRoots(approved)
	for _, p := range approved {
		if !slices.Contains(ordered, p) {
			ordered = append(ordered, p)
		}
	}
	handles := make([]windows.Handle, 0, len(ordered))
	defer func() {
		for _, h := range handles {
			windows.CloseHandle(h)
		}
	}()
	buf := make([]uint16, 32768)
	for _, p := range ordered {
		h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.PROCESS_TERMINATE|windows.SYNCHRONIZE, false, p.pid)
		if errors.Is(err, windows.ERROR_INVALID_PARAMETER) {
			continue // Already exited.
		}
		if err != nil {
			return errors.New("无法关闭 ChatGPT，请从系统托盘退出后重试")
		}
		handles = append(handles, h)
		born, err := processBirth(h)
		if err != nil || born != p.born || !pkg.desktopImage(h, buf) {
			return errors.New("ChatGPT 进程已变化，已取消更新，请重试")
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	for _, h := range handles {
		if err := windows.TerminateProcess(h, 1); err != nil {
			if state, waitErr := windows.WaitForSingleObject(h, 100); waitErr != nil || state != windows.WAIT_OBJECT_0 {
				return errors.New("无法关闭 ChatGPT，请从系统托盘退出后重试")
			}
		}
	}
	deadline := time.Now().Add(5 * time.Second)
	for _, h := range handles {
		ms := max(time.Until(deadline).Milliseconds(), 0)
		if state, err := windows.WaitForSingleObject(h, uint32(ms)); err != nil || state != windows.WAIT_OBJECT_0 {
			return errors.New("ChatGPT 尚未完全退出，已取消更新，请稍后重试")
		}
	}
	remaining, err := pkg.desktopProcesses()
	if err != nil {
		return err
	}
	if len(remaining) != 0 {
		return errors.New("检测到新的 ChatGPT 进程，已取消更新，请重试")
	}
	return ctx.Err()
}
