package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type object = map[string]any
type envelope struct {
	ID     json.RawMessage `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Message string `json:"message"`
	} `json:"error"`
}

// One reader owns stdout. Server requests have a separate ID space from client calls.
type client struct {
	cmd          *exec.Cmd
	stdin        io.WriteCloser
	writes       sync.Mutex
	mu           sync.Mutex
	seq          int
	calls        map[string]chan envelope
	questions    map[string]string
	active       map[string]bool
	refs         referenceService
	mcpProfiles  map[string]string
	mcpClosing   map[string]chan struct{}
	toolSampleMu sync.Mutex
	toolSource   sampleSource
	toolInit     *toolSampleInit // guarded by mu, also accessed by the event reader
	done         chan struct{}
	stopping     atomic.Bool
	emit         func(string)
}

func findCodex() (string, error) {
	if path, err := exec.LookPath("codex.exe"); err == nil {
		if root := os.Getenv("LOCALAPPDATA"); filepath.IsAbs(root) &&
			strings.EqualFold(filepath.Dir(filepath.Dir(path)), filepath.Join(root, "OpenAI", "Codex", "bin")) {
			return desktopCodex(path)
		}
		return path, nil
	}
	// GUI apps launched from Explorer may not inherit the desktop CLI's PATH.
	dir := os.Getenv("LOCALAPPDATA")
	if filepath.IsAbs(dir) {
		files, _ := filepath.Glob(filepath.Join(dir, "OpenAI", "Codex", "bin", "*", "codex.exe"))
		var newest time.Time
		var best string
		for _, path := range files {
			if f, e := os.Stat(path); e == nil && f.ModTime().After(newest) {
				newest = f.ModTime()
				best = path
			}
		}
		if best != "" {
			return desktopCodex(best)
		}
	}
	if path, err := exec.LookPath("codex"); err == nil && !strings.HasSuffix(strings.ToLower(path), ".cmd") {
		return path, nil
	}
	return desktopCodex("")
}

func launch(cmd *exec.Cmd, emit func(string)) (*client, error) {
	return launchTracked(cmd, nil, emit)
}

func launchTracked(cmd *exec.Cmd, ports *portTracker, emit func(string)) (*client, error) {
	return launchServer(cmd, ports, emit, false)
}

func launchServer(cmd *exec.Cmd, ports *portTracker, emit func(string), experimental bool) (*client, error) {
	hideConsole(cmd)
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		in.Close()
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	// Initialization can itself launch long-lived command runners. Proxy
	// probes are excluded, and terminal shells have their own jobs.
	if ports != nil {
		if err := ports.attach(cmd.Process); err != nil {
			log.Printf("无法跟踪 Codex 作业中的端口: %v", err)
		}
	}
	c := &client{cmd: cmd, stdin: in, calls: map[string]chan envelope{}, questions: map[string]string{}, active: map[string]bool{}, done: make(chan struct{}), emit: emit}
	go c.read(out)
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	init := object{"clientInfo": object{"name": "codepaw", "title": displayName, "version": appVersion.String()}}
	if experimental {
		init["capabilities"] = object{"experimentalApi": true}
	}
	_, err = c.call(ctx, "initialize", init)
	if err == nil {
		err = c.write(object{"method": "initialized", "params": object{}})
	}
	if err != nil {
		c.stop()
		return nil, err
	}
	return c, nil
}

func (c *client) write(msg object) error {
	c.writes.Lock()
	defer c.writes.Unlock()
	return json.NewEncoder(c.stdin).Encode(msg)
}

func (c *client) call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	ch := make(chan envelope, 1)
	c.mu.Lock()
	c.seq++
	id := c.seq
	key := fmt.Sprint(id)
	c.calls[key] = ch
	c.mu.Unlock()
	defer func() { c.mu.Lock(); delete(c.calls, key); c.mu.Unlock() }()
	if err := c.write(object{"method": method, "params": params, "id": id}); err != nil {
		return nil, err
	}
	select {
	case reply := <-ch:
		if reply.Error != nil {
			return nil, errors.New(reply.Error.Message)
		}
		return reply.Result, nil
	case <-c.done:
		return nil, errors.New("Codex 服务已断开")
	case <-ctx.Done():
		if method == "thread/sample" {
			// Cancel this RPC only. turn/interrupt would stop the user's next turn.
			c.mu.Lock()
			c.seq++
			cancelID := c.seq
			c.mu.Unlock()
			_ = c.write(object{"id": cancelID, "method": "thread/sample/cancel", "params": object{"requestId": id}})
			return nil, ctx.Err()
		}
		return nil, fmt.Errorf("%s 等待超时，请检查 Codex 连接", method)
	}
}

func (c *client) read(stdout io.Reader) {
	defer func() {
		_ = c.cmd.Wait()
		close(c.done)
		c.mu.Lock()
		server := c.refs.server
		c.mu.Unlock()
		if server != nil {
			_ = server.Close()
		}
		if !c.stopping.Load() {
			c.emit(`{"method":"codepaw/offline","params":{}}`)
		}
	}()
	reader := bufio.NewReaderSize(stdout, 65536)
	for {
		line, err := reader.ReadBytes('\n')
		if err != nil {
			return
		}
		var msg envelope
		if json.Unmarshal(line, &msg) != nil {
			continue
		}
		key := string(msg.ID)
		if msg.Method == "" {
			c.mu.Lock()
			ch := c.calls[key]
			c.mu.Unlock()
			if ch != nil {
				select {
				case ch <- msg:
				default:
				}
			}
			continue
		}
		if len(msg.ID) > 0 {
			switch msg.Method {
			case "item/fileChange/requestApproval", "item/commandExecution/requestApproval", "item/tool/requestUserInput", "item/permissions/requestApproval":
				c.mu.Lock()
				c.questions[key] = msg.Method
				c.mu.Unlock()
			case "mcpServer/elicitation/request":
				_ = c.write(object{"id": msg.ID, "result": object{"action": "decline"}})
				continue
			default:
				_ = c.write(object{"id": msg.ID, "error": object{"code": -32601, "message": "Unsupported client request"}})
				continue
			}
		}
		switch msg.Method {
		case "thread/closed":
			var event struct{ ThreadID string }
			if json.Unmarshal(msg.Params, &event) == nil {
				c.mcpClosed(event.ThreadID)
			}
		case "turn/started", "turn/completed", "serverRequest/resolved":
			var p struct {
				ThreadID  string
				RequestID json.RawMessage
				Turn      struct{ ID, Status string }
			}
			_ = json.Unmarshal(msg.Params, &p)
			c.mu.Lock()
			switch msg.Method {
			case "turn/started":
				c.active[p.ThreadID] = true
			case "turn/completed":
				delete(c.active, p.ThreadID)
				c.clearReferences(p.ThreadID)
				if init := c.toolInit; init != nil && init.thread == p.ThreadID {
					if p.Turn.Status == "completed" {
						init.done <- p.Turn.ID
					} else {
						init.done <- ""
					}
					c.toolInit = nil
				}
			case "serverRequest/resolved":
				delete(c.questions, string(p.RequestID))
			}
			c.mu.Unlock()
		}
		// Only relay the protocol events this client displays, never raw internal traces.
		if len(msg.ID) > 0 || strings.HasPrefix(msg.Method, "turn/") || strings.HasPrefix(msg.Method, "item/") ||
			msg.Method == "serverRequest/resolved" || msg.Method == "thread/tokenUsage/updated" || msg.Method == "thread/name/updated" ||
			msg.Method == "account/rateLimits/updated" || msg.Method == "account/updated" || msg.Method == "error" {
			c.emit(string(line))
		}
	}
}

func (c *client) answer(id, result string) error {
	c.mu.Lock()
	method, ok := c.questions[id]
	c.mu.Unlock()
	if !ok || !json.Valid([]byte(result)) {
		return errors.New("请求无效或已处理")
	}
	if method == "item/commandExecution/requestApproval" || method == "item/fileChange/requestApproval" {
		var v struct{ Decision string }
		if json.Unmarshal([]byte(result), &v) != nil || (v.Decision != "accept" && v.Decision != "decline" && v.Decision != "cancel") {
			return errors.New("无效的审批选项")
		}
	}
	if err := c.write(object{"id": json.RawMessage(id), "result": json.RawMessage(result)}); err != nil {
		return err
	}
	c.mu.Lock()
	delete(c.questions, id)
	c.mu.Unlock()
	return nil
}

func (c *client) stop() {
	c.stopping.Store(true)
	_ = c.stdin.Close()
	select {
	case <-c.done:
	case <-time.After(5 * time.Second):
		_ = c.cmd.Process.Kill()
		<-c.done
	}
}
