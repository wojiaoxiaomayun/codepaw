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
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Keep the Codex job across app-server reconnects. Each terminal has a
// separate job so even a detached service retains its original project.
type portTracker struct {
	mu sync.Mutex
	portGroup
	terminals map[string]*portGroup
	shown     map[string]uint32
}

type portGroup struct {
	job     windows.Handle
	server  uint32
	known   map[uint32]int64 // creation time of each verified member of this instance's process tree
	jobErr  error
	project string // initial project directory of the terminal, empty for Codex
}

type portService struct {
	ID         string   `json:"id"`
	PID        uint32   `json:"pid"`
	Name       string   `json:"name"`
	Executable string   `json:"executable"`
	Source     string   `json:"source"`
	Project    string   `json:"project,omitempty"`
	Addresses  []string `json:"addresses"`
}

func (p *portTracker) attach(server *os.Process) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.portGroup.attach(server, windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE)
}

func (p *portTracker) attachTerminal(id, project string, shell *os.Process) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.terminals == nil {
		p.terminals = make(map[string]*portGroup)
	}
	g := &portGroup{project: project}
	p.terminals[id] = g
	return g.attach(shell, 0)
}

func (p *portTracker) terminalExited(id string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if g := p.terminals[id]; g != nil {
		delete(g.known, g.server)
		g.server = 0
		// A background child can outlive its shell. Retire empty jobs now
		// and recheck the remaining jobs on subsequent refreshes.
		if active, err := g.collect(make(map[uint32]*portProcess)); err == nil && !active {
			g.close()
			delete(p.terminals, id)
		}
	}
}

// Each shortcut owns a dedicated job. A build tool may have launched
// several processes below PowerShell (for example npm -> node -> vite).
func (p *portTracker) stopCommand(id string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if g := p.terminals[id]; g != nil && g.job != 0 && g.jobErr == nil {
		_ = windows.TerminateJobObject(g.job, 1)
	}
}

func (p *portGroup) attach(server *os.Process, jobFlags uint32) (err error) {
	defer func() { p.jobErr = err }()
	if p.known == nil {
		p.known = make(map[uint32]int64)
	}
	delete(p.known, p.server)
	p.server = uint32(server.Pid)
	if err := server.WithHandle(func(h uintptr) {
		if born, err := processBirth(windows.Handle(h)); err == nil {
			p.known[p.server] = born
		}
	}); err != nil {
		return err
	}
	if p.job == 0 {
		job, err := windows.CreateJobObject(nil, nil)
		if err != nil {
			return err
		}
		// Don't block tools that explicitly require a separate job.
		var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
		limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_BREAKAWAY_OK | jobFlags
		if _, err = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
			uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); err != nil {
			windows.CloseHandle(job)
			return err
		}
		p.job = job
	}
	// ConPTY supplies os.FindProcess handles without PROCESS_SET_QUOTA.
	// Open an assignment handle while the original process is still pinned.
	if p.project != "" {
		h, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, p.server)
		if err != nil {
			return err
		}
		defer windows.CloseHandle(h)
		born, err := processBirth(h)
		if err != nil || born != p.known[p.server] {
			return errPortChanged
		}
		return windows.AssignProcessToJobObject(p.job, h)
	}
	var assigned error
	if err := server.WithHandle(func(h uintptr) {
		assigned = windows.AssignProcessToJobObject(p.job, windows.Handle(h))
	}); err != nil {
		return err
	}
	return assigned
}

func (p *portTracker) close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.portGroup.close()
	for _, g := range p.terminals {
		g.close()
	}
	p.terminals, p.shown = nil, nil
}

func (p *portGroup) close() {
	if p.job != 0 {
		windows.CloseHandle(p.job)
	}
	*p = portGroup{}
}

func processBirth(h windows.Handle) (int64, error) {
	var created, exited, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(h, &created, &exited, &kernel, &user); err != nil {
		return 0, err
	}
	return created.Nanoseconds(), nil
}

// A command may launch a service in another job, then exit before the
// toolbar polls. Observe parentage while a turn is in progress, even when
// the window is hidden. No command lines, working directories or ports are
// used to infer ownership.
func (p *portTracker) monitor(c *client) {
	tick := time.NewTicker(500 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-c.done:
			return
		case <-tick.C:
			c.mu.Lock()
			busy := len(c.active) != 0
			c.mu.Unlock()
			if !busy {
				continue
			}
			p.mu.Lock()
			if p.server == uint32(c.cmd.Process.Pid) {
				_ = p.observeTree()
			}
			p.mu.Unlock()
		}
	}
}

// Only follow edges whose parent is independently verified. Reject a child
// older than its parent (reused parent PID) or newer than the snapshot
// (reused child PID). Once verified, a child can outlive its parent.
func (p *portTracker) observeTree() error {
	if len(p.known) == 0 && len(p.terminals) == 0 {
		return nil
	}
	before := time.Now().UnixNano()
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(snapshot)
	children := make(map[uint32][]uint32)
	var entry windows.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))
	for err = windows.Process32First(snapshot, &entry); err == nil; err = windows.Process32Next(snapshot, &entry) {
		children[entry.ParentProcessID] = append(children[entry.ParentProcessID], entry.ProcessID)
	}
	if err != windows.ERROR_NO_MORE_FILES {
		return err
	}
	p.portGroup.observe(children, before)
	for _, g := range p.terminals {
		g.observe(children, before)
	}
	return nil
}

func (p *portGroup) observe(children map[uint32][]uint32, before int64) {
	if len(p.known) == 0 {
		return
	}
	next := make(map[uint32]int64)
	var visit func(uint32, int64)
	visit = func(pid uint32, parentBirth int64) {
		if pid == 0 || next[pid] != 0 {
			return
		}
		h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
		if err != nil {
			return
		}
		born, err := processBirth(h)
		windows.CloseHandle(h)
		if err != nil || born > before || born < parentBirth || (parentBirth == 0 && p.known[pid] != born) {
			return
		}
		next[pid] = born
		for _, child := range children[pid] {
			visit(child, born)
		}
	}
	for pid := range p.known {
		visit(pid, 0)
	}
	p.known = next
}

type portProcess struct {
	group *portGroup
	binds []netip.AddrPort
}

// Return whether this group still owns any children, even non-listeners.
func (p *portGroup) collect(result map[uint32]*portProcess) (bool, error) {
	active := false
	add := func(pid uint32) {
		if pid != 0 && pid != p.server {
			active = true
			if result[pid] == nil {
				result[pid] = &portProcess{group: p}
			}
		}
	}
	for pid := range p.known {
		add(pid)
	}
	// JOBOBJECT_BASIC_PROCESS_ID_LIST has two DWORDs followed by pointer-sized IDs.
	const stride = int(unsafe.Sizeof(uintptr(0)))
	for size := 64; p.job != 0; size *= 2 {
		buf := make([]byte, 8+size*stride)
		err := windows.QueryInformationJobObject(p.job, windows.JobObjectBasicProcessIdList,
			uintptr(unsafe.Pointer(&buf[0])), uint32(len(buf)), nil)
		if err == windows.ERROR_MORE_DATA {
			continue
		}
		if err != nil {
			return false, err
		}
		count := int(binary.LittleEndian.Uint32(buf[4:]))
		for i := 0; i < count; i++ {
			add(binary.LittleEndian.Uint32(buf[8+i*stride:]))
		}
		break
	}
	return active, nil
}

// Collect all groups before reading the two system TCP tables. The number
// of process snapshots and TCP table reads does not grow with the tab count.
func (p *portTracker) listeners() (map[uint32]*portProcess, error) {
	result := make(map[uint32]*portProcess)
	treeErr := p.observeTree()
	if treeErr != nil && p.jobErr != nil {
		return nil, treeErr
	}
	if _, err := p.portGroup.collect(result); err != nil {
		return nil, err
	}
	for id, g := range p.terminals {
		if treeErr != nil && g.jobErr != nil {
			return nil, treeErr
		}
		active, err := g.collect(result)
		if err != nil {
			return nil, err
		}
		if g.server == 0 && !active {
			g.close()
			delete(p.terminals, id)
		}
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

func addListeners(members map[uint32]*portProcess, family int) error {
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
		process := members[pid]
		if process == nil {
			continue
		}
		addr, _ := netip.AddrFromSlice(row[addressStart : addressStart+addressSize])
		port := binary.BigEndian.Uint16(row[portStart:])
		process.binds = append(process.binds, netip.AddrPortFrom(addr.Unmap(), port))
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

func (process *portProcess) describe(h windows.Handle, pid uint32) (portService, error) {
	if process == nil || pid == process.group.server || len(process.binds) == 0 {
		return portService{}, errPortChanged
	}
	p := process.group
	born, err := processBirth(h)
	if err != nil {
		return portService{}, err
	}
	if p.known[pid] != born {
		// A null job means "any job" to Windows. Never use it for authorization.
		if p.job == 0 {
			return portService{}, errPortChanged
		}
		var member int32
		ok, _, _ := isProcessInJob.Call(uintptr(h), uintptr(p.job), uintptr(unsafe.Pointer(&member)))
		if ok == 0 || member == 0 {
			return portService{}, errPortChanged
		}
	}
	name := make([]uint16, 32768)
	size := uint32(len(name))
	if err := windows.QueryFullProcessImageName(h, 0, &name[0], &size); err != nil {
		return portService{}, err
	}
	path := windows.UTF16ToString(name[:size])
	source := "codex"
	if p.project != "" {
		source = "terminal"
	}
	slices.SortFunc(process.binds, netip.AddrPort.Compare)
	process.binds = slices.Compact(process.binds)
	return portService{
		ID:         fmt.Sprintf("%d/%d/%v", pid, born, process.binds),
		Source:     source,
		Project:    p.project,
		PID:        pid,
		Name:       filepath.Base(path),
		Executable: path,
		Addresses:  browserAddresses(process.binds),
	}, nil
}

func (b *Board) ListPortServices() ([]portService, error) {
	p := &b.ports
	p.mu.Lock()
	defer p.mu.Unlock()
	listeners, err := p.listeners()
	if err != nil {
		return nil, fmt.Errorf("读取端口失败: %w", err)
	}
	if p.jobErr != nil && len(p.known) == 0 && len(p.terminals) == 0 {
		return nil, fmt.Errorf("无法跟踪 Codex 进程: %w", p.jobErr)
	}
	list := []portService{}
	p.shown = make(map[string]uint32)
	for pid, process := range listeners {
		if len(process.binds) == 0 {
			continue
		}
		h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
		if err != nil {
			continue
		}
		service, err := process.describe(h, pid)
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
var errSharedPorts = errors.New("该进程监听多个端口，请确认停止整个服务")

// A per-port request must never silently expand into a multi-port stop.
func (b *Board) StopPort(id string, port uint16) error {
	if port == 0 {
		return errPortChanged
	}
	return b.stopPort(id, port)
}

func (b *Board) StopPortService(id string) error {
	return b.stopPort(id, 0)
}

func (b *Board) stopPort(id string, port uint16) error {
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
	process := listeners[pid]
	service, err := process.describe(h, pid)
	if err != nil || service.ID != id {
		return errPortChanged
	}
	if port != 0 {
		if !slices.ContainsFunc(process.binds, func(addr netip.AddrPort) bool { return addr.Port() == port }) {
			return errPortChanged
		}
		if slices.ContainsFunc(process.binds, func(addr netip.AddrPort) bool { return addr.Port() != port }) {
			return errSharedPorts
		}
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
