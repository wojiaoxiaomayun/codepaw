package main

import (
	"encoding/binary"
	"errors"
	"fmt"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// One unnamed job per Board, retained across app-server reconnects. Children
// stay in the job when an intermediate shell exits. Closing this handle does
// not stop any of the services.
type portTracker struct {
	mu     sync.Mutex
	job    windows.Handle
	server uint32
	shown  map[string]uint32
}

type portService struct {
	ID         string   `json:"id"`
	PID        uint32   `json:"pid"`
	Name       string   `json:"name"`
	Executable string   `json:"executable"`
	Addresses  []string `json:"addresses"`
}

func (p *portTracker) attach(server *os.Process) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.job == 0 {
		job, err := windows.CreateJobObject(nil, nil)
		if err != nil {
			return err
		}
		// Don't block tools that explicitly require a separate job. Such
		// processes will not be offered for management.
		var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
		limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_BREAKAWAY_OK
		if _, err = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
			uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); err != nil {
			windows.CloseHandle(job)
			return err
		}
		p.job = job
	}
	var assigned error
	if err := server.WithHandle(func(h uintptr) {
		assigned = windows.AssignProcessToJobObject(p.job, windows.Handle(h))
	}); err != nil {
		return err
	}
	if assigned == nil {
		p.server = uint32(server.Pid)
	}
	return assigned
}

func (p *portTracker) close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.job != 0 {
		windows.CloseHandle(p.job)
		p.job = 0
		p.shown = nil
	}
}

// JOBOBJECT_BASIC_PROCESS_ID_LIST has two DWORDs followed by pointer-sized IDs.
func (p *portTracker) listeners() (map[uint32][]netip.AddrPort, error) {
	result := make(map[uint32][]netip.AddrPort)
	if p.job == 0 {
		return result, nil
	}
	const stride = int(unsafe.Sizeof(uintptr(0)))
	for size := 64; ; size *= 2 {
		buf := make([]byte, 8+size*stride)
		err := windows.QueryInformationJobObject(p.job, windows.JobObjectBasicProcessIdList,
			uintptr(unsafe.Pointer(&buf[0])), uint32(len(buf)), nil)
		if err == windows.ERROR_MORE_DATA {
			continue
		}
		if err != nil {
			return nil, err
		}
		count := int(binary.LittleEndian.Uint32(buf[4:]))
		for i := 0; i < count; i++ {
			pid := binary.LittleEndian.Uint32(buf[8+i*stride:])
			if pid != 0 && pid != p.server {
				result[pid] = nil
			}
		}
		break
	}
	if len(result) != 0 {
		for _, family := range []int{windows.AF_INET, windows.AF_INET6} {
			if err := addListeners(result, family); err != nil {
				return nil, err
			}
		}
	}
	return result, nil
}

var getExtendedTCPTable = windows.NewLazySystemDLL("iphlpapi.dll").NewProc("GetExtendedTcpTable")
var isProcessInJob = windows.NewLazySystemDLL("kernel32.dll").NewProc("IsProcessInJob")

func addListeners(members map[uint32][]netip.AddrPort, family int) error {
	const ownerPIDListener = 3 // TCP_TABLE_OWNER_PID_LISTENER
	size := uint32(16384)
	var buf []byte
	for {
		buf = make([]byte, size)
		code, _, _ := getExtendedTCPTable.Call(uintptr(unsafe.Pointer(&buf[0])),
			uintptr(unsafe.Pointer(&size)), 0, uintptr(family), ownerPIDListener, 0)
		if syscall.Errno(code) == windows.ERROR_INSUFFICIENT_BUFFER {
			continue
		}
		if family == windows.AF_INET6 && syscall.Errno(code) == windows.ERROR_NOT_SUPPORTED {
			return nil
		}
		if code != 0 {
			return syscall.Errno(code)
		}
		break
	}
	// MIB_TCPROW_OWNER_PID and MIB_TCP6ROW_OWNER_PID. The port and
	// address use network byte order, the row count and PID use native order.
	rowSize, addressStart, addressSize, portStart := 24, 4, 4, 8
	if family == windows.AF_INET6 {
		rowSize, addressStart, addressSize, portStart = 56, 0, 16, 20
	}
	count := int(binary.LittleEndian.Uint32(buf))
	for i := 0; i < count; i++ {
		row := buf[4+i*rowSize:][:rowSize]
		pid := binary.LittleEndian.Uint32(row[rowSize-4:])
		if _, ok := members[pid]; !ok {
			continue
		}
		addr, _ := netip.AddrFromSlice(row[addressStart : addressStart+addressSize])
		port := binary.BigEndian.Uint16(row[portStart:])
		members[pid] = append(members[pid], netip.AddrPortFrom(addr.Unmap(), port))
	}
	return nil
}

// Normalize wildcard binds for the browser. Prefer IPv4 for dual-stack
// loopback listeners, but retain distinct bindings on specific interfaces.
func browserAddresses(binds []netip.AddrPort) []string {
	var addresses []string
	loopback4 := netip.AddrFrom4([4]byte{127, 0, 0, 1})
	seen := make(map[uint16]bool)
	for _, bind := range binds {
		addr := bind.Addr()
		if addr.IsUnspecified() {
			addr = netip.IPv6Loopback()
			if bind.Addr().Is4() {
				addr = loopback4
			}
		}
		if addr == netip.IPv6Loopback() || addr == loopback4 {
			if seen[bind.Port()] {
				continue
			}
			seen[bind.Port()] = true
		}
		addresses = append(addresses, netip.AddrPortFrom(addr, bind.Port()).String())
	}
	return addresses
}

func (p *portTracker) describe(h windows.Handle, pid uint32, binds []netip.AddrPort) (portService, error) {
	var member int32
	ok, _, _ := isProcessInJob.Call(uintptr(h), uintptr(p.job), uintptr(unsafe.Pointer(&member)))
	if ok == 0 || member == 0 || pid == p.server || len(binds) == 0 {
		return portService{}, errPortChanged
	}
	var created, exited, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(h, &created, &exited, &kernel, &user); err != nil {
		return portService{}, err
	}
	name := make([]uint16, 32768)
	size := uint32(len(name))
	if err := windows.QueryFullProcessImageName(h, 0, &name[0], &size); err != nil {
		return portService{}, err
	}
	path := windows.UTF16ToString(name[:size])
	slices.SortFunc(binds, netip.AddrPort.Compare)
	binds = slices.Compact(binds)
	return portService{
		ID:  fmt.Sprintf("%d/%d/%v", pid, created.Nanoseconds(), binds),
		PID: pid, Name: filepath.Base(path), Executable: path, Addresses: browserAddresses(binds),
	}, nil
}

func (b *Board) ListPortServices() ([]portService, error) {
	p := &b.ports
	p.mu.Lock()
	defer p.mu.Unlock()
	listeners, err := p.listeners()
	if err != nil {
		return nil, fmt.Errorf("读取 Codex 端口失败: %w", err)
	}
	list := []portService{}
	p.shown = make(map[string]uint32)
	for pid, binds := range listeners {
		if len(binds) == 0 {
			continue
		}
		h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
		if err != nil {
			continue
		}
		service, err := p.describe(h, pid, binds)
		windows.CloseHandle(h)
		if err == nil {
			p.shown[service.ID] = pid
			list = append(list, service)
		}
	}
	slices.SortFunc(list, func(a, b portService) int { return int(a.PID) - int(b.PID) })
	return list, nil
}

var errPortChanged = errors.New("服务或监听端口已变化，请刷新后重试")

func (b *Board) StopPortService(id string) error {
	p := &b.ports
	p.mu.Lock()
	defer p.mu.Unlock()
	pid, ok := p.shown[id]
	if !ok {
		return errPortChanged
	}
	// Revalidate the job, creation time and entire set of listeners on the
	// same process handle used to stop it. Never kill by a caller-supplied PID.
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.PROCESS_TERMINATE|windows.SYNCHRONIZE, false, pid)
	if err != nil {
		return fmt.Errorf("服务已退出或无权停止: %w", err)
	}
	defer windows.CloseHandle(h)
	listeners, err := p.listeners()
	if err != nil {
		return err
	}
	service, err := p.describe(h, pid, listeners[pid])
	if err != nil || service.ID != id {
		return errPortChanged
	}
	if err := windows.TerminateProcess(h, 1); err != nil {
		return fmt.Errorf("停止服务失败: %w", err)
	}
	delete(p.shown, id)
	if result, err := windows.WaitForSingleObject(h, 2000); err != nil || result != windows.WAIT_OBJECT_0 {
		return errors.New("进程仍在退出，请稍后刷新")
	}
	return nil
}
