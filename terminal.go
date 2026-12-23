package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"

	pty "github.com/aymanbagabas/go-pty"
	"github.com/egoist/mygo"
)

func projectDirectory(path string) (string, error) {
	if !filepath.IsAbs(path) {
		return "", errors.New("请选择项目目录")
	}
	path = filepath.Clean(path)
	if info, err := os.Stat(path); err != nil || !info.IsDir() {
		return "", errors.New("项目目录不存在或无法访问")
	}
	return path, nil
}

func (b *Board) OpenProjectFolder(cwd string) error {
	path, err := projectDirectory(cwd)
	if err != nil {
		return err
	}
	return mygo.Shell.OpenPath(path)
}

func validTerminalURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") &&
		u.Hostname() != "" && u.User == nil && !strings.ContainsAny(raw, "\\\" \t\r\n")
}

func (b *Board) OpenTerminalURL(raw string) error {
	if !validTerminalURL(raw) {
		return errors.New("仅支持不含登录信息的 HTTP 或 HTTPS 网址")
	}
	return mygo.Shell.OpenExternal(raw)
}

type terminalPool struct {
	mu     sync.Mutex
	tabs   map[string]*localTerminal
	closed bool
}

type localTerminal struct {
	console  pty.Pty
	process  *os.Process
	output   chan []byte
	stop     chan struct{}
	done     chan struct{}
	command  bool
	exitCode int // published by closing done
}

func validDimensions(cols, rows int) bool {
	return cols >= 2 && cols <= 1000 && rows >= 1 && rows <= 500
}

func (b *Board) TerminalStart(cwd string, cols, rows int) (string, error) {
	path, err := projectDirectory(cwd)
	if err != nil {
		return "", err
	}
	return b.startTerminal(path, path, cols, rows, nil)
}

func (b *Board) startTerminal(project, path string, cols, rows int, task *projectCommand) (string, error) {
	if !validDimensions(cols, rows) {
		return "", errors.New("无效的终端尺寸")
	}
	shell, err := terminalShell()
	if err != nil {
		return "", err
	}
	pool := &b.terminals
	pool.mu.Lock()
	defer pool.mu.Unlock()
	if pool.closed {
		return "", errors.New("应用正在退出")
	}
	console, err := pty.New()
	if err != nil {
		return "", fmt.Errorf("无法创建 Windows 终端: %w", err)
	}
	if err = console.Resize(cols, rows); err != nil {
		console.Close()
		return "", err
	}
	// The directory is passed as a working directory, never as shell input.
	// Let PowerShell load its normal profiles, including custom prompt modules.
	args := []string{"-NoLogo"}
	env := codexEnv()
	if task != nil {
		args = append(args, "-Command", task.Command+"\nif (-not $?) { if ($LASTEXITCODE) { exit $LASTEXITCODE }; exit 1 }")
		for key, value := range task.Env {
			env = append(env, key+"="+value)
		}
	}
	cmd := console.Command(shell, args...)
	cmd.Dir = path
	cmd.Env = env
	if err = cmd.Start(); err != nil {
		console.Close()
		return "", fmt.Errorf("无法启动 PowerShell: %w", err)
	}
	id := rand.Text()
	// Register the shell before returning the tab ID, so the very first
	// command is already covered, even if its launcher exits immediately.
	if err := b.ports.attachTerminal(id, project, cmd.Process); err != nil {
		log.Printf("无法跟踪终端作业中的端口: %v", err)
	}
	t := &localTerminal{
		console: console, process: cmd.Process, output: make(chan []byte, 8),
		stop: make(chan struct{}), done: make(chan struct{}), command: task != nil, exitCode: -1,
	}
	if pool.tabs == nil {
		pool.tabs = make(map[string]*localTerminal)
	}
	pool.tabs[id] = t
	go t.drain()
	go func() {
		_ = cmd.Wait()
		if cmd.ProcessState != nil {
			t.exitCode = cmd.ProcessState.ExitCode()
		}
		b.ports.terminalExited(id)
		_ = console.Close()
		close(t.done)
	}()
	return id, nil
}

// Bound the backlog even when a command prints continuously. ConPTY must
// still be drained during ClosePseudoConsole, including after the tab closes.
func (t *localTerminal) drain() {
	defer close(t.output)
	buf := make([]byte, 32*1024)
	for {
		n, err := t.console.Read(buf)
		if n > 0 {
			select {
			case t.output <- append([]byte(nil), buf[:n]...):
			case <-t.stop:
			}
		}
		if err != nil {
			return
		}
	}
}

func (p *terminalPool) get(id string) *localTerminal {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.tabs[id]
}

func (b *Board) TerminalRead(ctx context.Context, id string) (string, error) {
	chunk, err := b.readTerminal(ctx, id)
	return chunk.Data, err
}

type terminalChunk struct {
	Data     string `json:"data"`
	ExitCode int    `json:"exitCode"`
}

func (b *Board) readTerminal(ctx context.Context, id string) (terminalChunk, error) {
	t := b.terminals.get(id)
	if t == nil {
		return terminalChunk{ExitCode: -1}, nil
	}
	select {
	case raw, ok := <-t.output:
		if !ok {
			b.TerminalClose(id)
			<-t.done
			return terminalChunk{ExitCode: t.exitCode}, nil
		}
		// A read can split a UTF-8 character. xterm decodes the original bytes.
		return terminalChunk{Data: base64.StdEncoding.EncodeToString(raw)}, nil
	case <-t.stop:
		return terminalChunk{ExitCode: -1}, nil
	case <-ctx.Done():
		b.TerminalClose(id)
		return terminalChunk{}, ctx.Err()
	}
}

func (b *Board) TerminalClipboardText(id string) (string, error) {
	if b.terminals.get(id) == nil {
		return "", errors.New("终端已退出")
	}
	return mygo.Clipboard.ReadText(), nil
}

func (b *Board) TerminalWrite(id, data string) error {
	t := b.terminals.get(id)
	if t == nil {
		return errors.New("终端已退出")
	}
	_, err := t.console.Write([]byte(data))
	return err
}

func (b *Board) TerminalResize(id string, cols, rows int) error {
	if !validDimensions(cols, rows) {
		return errors.New("无效的终端尺寸")
	}
	if t := b.terminals.get(id); t != nil {
		select {
		case <-t.done:
			return nil
		default:
		}
		return t.console.Resize(cols, rows)
	}
	return nil
}

func (b *Board) TerminalClose(id string) {
	pool := &b.terminals
	pool.mu.Lock()
	t := pool.tabs[id]
	delete(pool.tabs, id)
	pool.mu.Unlock()
	if t != nil {
		close(t.stop)
		if t.command {
			b.ports.stopCommand(id)
		}
		_ = t.process.Kill()
		<-t.done
	}
}

func (p *terminalPool) count() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.tabs)
}

func (b *Board) closeTerminals() {
	p := &b.terminals
	p.mu.Lock()
	p.closed = true
	var ids []string
	for id := range p.tabs {
		ids = append(ids, id)
	}
	p.mu.Unlock()
	for _, id := range ids {
		b.TerminalClose(id)
	}
}
