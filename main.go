package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/egoist/mygo"
)

const displayName = "CodePaw"

// Folder shortcuts resolve stored locations, never caller-supplied paths.
func dataFolder(kind string) (string, error) {
	switch kind {
	case "workspace", "previous":
		file, err := workspaceConfigFile()
		if err != nil {
			return "", err
		}
		paths, err := readWorkspacePaths(file)
		if kind == "previous" {
			if err != nil || !filepath.IsAbs(paths.Previous) {
				return "", errors.New("没有可打开的原工作目录")
			}
			return paths.Previous, nil
		}
		return paths.Current, err
	case "config":
		return mygo.App.Path(mygo.PathUserData)
	default:
		return "", errors.New("未知的数据目录")
	}
}

func (b *Board) OpenDataFolder(kind string) error {
	dir, err := dataFolder(kind)
	if err != nil {
		return err
	}
	return mygo.Shell.OpenPath(dir)
}

//go:embed all:dist
var web embed.FS
var updates = mygo.NewEvent[string]("codex")

type Board struct {
	skillPicks    sync.Map
	skillImports  sync.Map
	libraryJobs   sync.Map
	moving        atomic.Bool
	rolePreviews  sync.Map
	storeMu       sync.Mutex
	store         *workspaceStore
	mu            sync.Mutex
	gitWrite      sync.Mutex
	projectWrite  sync.Mutex
	rpc           *client
	proxy         networkProxy
	images        imageFiles
	undo          undoJournal
	tray          boardTray
	terminals     terminalPool
	ports         portTracker
	updater       appUpdater
	editorMu      sync.Mutex
	pickedEditors map[string]bool
	fileApps      sync.Map
}

func (b *Board) current() *client {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.rpc != nil {
		select {
		case <-b.rpc.done:
			return nil
		default:
		}
	}
	return b.rpc
}

func newCommand() (*exec.Cmd, error) {
	return codexCommand(context.Background(), networkProxy{})
}

func codexCommand(ctx context.Context, proxy networkProxy) (*exec.Cmd, error) {
	path, err := findCodex()
	if err != nil {
		return nil, err
	}
	// Enable interactive questions only for the server started by Board.
	cmd := exec.CommandContext(ctx, path, "app-server", "--stdio", "-c", "features.default_mode_request_user_input=true", "-c", "thread_unload_delay_secs=1")
	cmd.Dir, _ = os.UserHomeDir()
	cmd.Env = proxy.environment(codexEnv())
	return cmd, nil
}

func codexEnv() []string {
	var result []string
	for _, env := range os.Environ() {
		name, _, _ := strings.Cut(env, "=")
		// Don't inherit the identity or app-specific pipes of a launching Codex turn.
		if strings.HasPrefix(strings.ToUpper(name), "CODEX_") && name != "CODEX_HOME" && name != "CODEX_API_KEY" && name != "CODEX_POWERSHELL_PATH" {
			continue
		}
		result = append(result, env)
	}
	return result
}

func (b *Board) Connect(mode, address string) error {
	proxy, err := parseProxy(mode, address)
	if err != nil {
		return err
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.rpc != nil {
		select {
		case <-b.rpc.done:
		default:
			if b.proxy == proxy {
				return nil
			}
			b.rpc.mu.Lock()
			busy := len(b.rpc.active) > 0 || len(b.rpc.questions) > 0
			b.rpc.mu.Unlock()
			if busy {
				return errors.New("请等待当前任务和审批结束后再切换代理")
			}
			b.rpc.stop()
		}
	}
	b.proxy = proxy
	cmd, err := codexCommand(context.Background(), proxy)
	if err != nil {
		return err
	}
	c, err := launchServer(cmd, &b.ports, func(line string) {
		line = b.undo.observe(line)
		if strings.Contains(line, `"localImage"`) || strings.Contains(line, `"imageGeneration"`) {
			line = string(b.images.link([]byte(line)))
		}
		_ = updates.Broadcast(line)
	}, true) // thread/sample and its cancellation require the experimental API.
	if err != nil {
		return fmt.Errorf("无法启动 Codex: %w", err)
	}
	b.rpc = c
	go b.ports.monitor(c)
	return nil
}

// Codex uses a sandbox string on threads and a tagged policy object on turns.
// Set both explicitly so reducing access also works on a thread already loaded.
func applyAccess(method string, params object) error {
	mode, _ := params["access"].(string)
	delete(params, "access")
	delete(params, "sandbox")
	delete(params, "sandboxPolicy")
	delete(params, "permissions")
	delete(params, "config")
	var sandbox, policy string
	params["approvalPolicy"] = "on-request"
	switch mode {
	case "workspace":
		sandbox, policy = "workspace-write", "workspaceWrite"
	case "read-only":
		sandbox, policy = "read-only", "readOnly"
	case "full":
		sandbox, policy = "danger-full-access", "dangerFullAccess"
		params["approvalPolicy"] = "never"
	default:
		return errors.New("请选择有效的访问权限")
	}
	if method == "turn/start" {
		params["sandboxPolicy"] = object{"type": policy}
	} else {
		params["sandbox"] = sandbox
	}
	return nil
}

// Codex fuzzy search returns no matches for an empty query. Only list the
// immediate project entries until the user starts typing a search term.
func projectEntries(cwd string) (string, error) {
	entries, err := os.ReadDir(cwd)
	if err != nil {
		return "", err
	}
	files := []object{}
	for _, entry := range entries {
		name := entry.Name()
		if name == ".git" || name == ".svn" || name == "node_modules" || entry.Type()&os.ModeSymlink != 0 {
			continue
		}
		kind := "file"
		if entry.IsDir() {
			kind = "directory"
		}
		files = append(files, object{"path": name, "match_type": kind})
		if len(files) == 100 {
			break
		}
	}
	data, err := json.Marshal(object{"files": files})
	return string(data), err
}

// Keep only display metadata for pasted spans. Offsets from the JSON request
// count UTF-8 bytes and must fall on character boundaries.
func steerPastes(text string, raw any) []object {
	elements, _ := raw.([]any)
	var clean []object
	last := 0
	for _, value := range elements {
		element, _ := value.(object)
		label, _ := element["placeholder"].(string)
		span, _ := element["byteRange"].(object)
		start, hasStart := span["start"].(float64)
		end, hasEnd := span["end"].(float64)
		a, b := int(start), int(end)
		if !strings.HasPrefix(label, "[已粘贴文本 · ") || !hasStart || !hasEnd ||
			float64(a) != start || float64(b) != end || a < last || b <= a || b > len(text) ||
			!utf8.RuneStart(text[a]) || (b < len(text) && !utf8.RuneStart(text[b])) {
			continue
		}
		clean = append(clean, object{"placeholder": label, "byteRange": object{"start": a, "end": b}})
		last = b
	}
	return clean
}

// Steering adds input to an existing turn. It cannot change permissions,
// select a new model, grant thread references or load arbitrary image paths.
func steerParams(params object) (object, error) {
	thread, _ := params["threadId"].(string)
	turn, _ := params["expectedTurnId"].(string)
	input, _ := params["input"].([]any)
	if thread == "" || turn == "" || len(input) == 0 || params["codePawReferenceIds"] != nil {
		return nil, errors.New("请在当前轮次追加消息，会话引用请排队发送")
	}
	parts := make([]object, 0, len(input))
	for _, value := range input {
		part, _ := value.(object)
		switch part["type"] {
		case "text":
			text, _ := part["text"].(string)
			if strings.TrimSpace(text) == "" {
				return nil, errors.New("请输入回复内容")
			}
			clean := object{"type": "text", "text": text}
			if elements := steerPastes(text, part["text_elements"]); len(elements) > 0 {
				clean["text_elements"] = elements
			}
			parts = append(parts, clean)
		case "image":
			url, _ := part["url"].(string)
			header, data, _ := strings.Cut(url, ",")
			if data == "" || (header != "data:image/png;base64" && header != "data:image/jpeg;base64" &&
				header != "data:image/webp;base64" && header != "data:image/gif;base64") {
				return nil, errors.New("请使用本地图片附件")
			}
			parts = append(parts, object{"type": "image", "url": url})
		case "skill":
			name, _ := part["name"].(string)
			path, _ := part["path"].(string)
			if name == "" || !filepath.IsAbs(path) || !strings.EqualFold(filepath.Base(path), "SKILL.md") {
				return nil, errors.New("请选择有效的技能")
			}
			parts = append(parts, object{"type": "skill", "name": name, "path": path})
		default:
			return nil, errors.New("此附件请排队发送")
		}
	}
	return object{"threadId": thread, "expectedTurnId": turn, "input": parts}, nil
}

// Keep the webview's IPC surface limited to the operations offered by this board.
func (b *Board) Request(ctx context.Context, method, body string) (string, error) {
	c := b.current()
	if c == nil {
		return "", errors.New("Codex 未连接")
	}
	var params object
	if json.Unmarshal([]byte(body), &params) != nil || params == nil {
		return "", errors.New("参数格式无效")
	}
	timeout := 90 * time.Second
	mcpSelection := params["codePawMcp"]
	delete(params, "codePawMcp")
	switch method {
	case "account/rateLimits/read":
		// Only the default provider's usage. Don't request individual reset credit IDs.
		params = object{"excludeResetCreditDetails": true}
		timeout = 15 * time.Second
	case "thread/list", "thread/turns/list", "thread/read", "model/list", "turn/interrupt":
	case "thread/archive", "thread/unarchive", "thread/name/set":
		thread, _ := params["threadId"].(string)
		if !referenceID.MatchString(thread) {
			return "", errors.New("请选择有效的会话")
		}
		name, _ := params["name"].(string)
		params = object{"threadId": thread}
		if method == "thread/name/set" {
			name = strings.TrimSpace(name)
			if name == "" || len([]rune(name)) > 120 {
				return "", errors.New("请输入不超过 120 个字符的会话名称")
			}
			params["name"] = name
		} else {
			c.mu.Lock()
			active := c.active[thread]
			c.mu.Unlock()
			if active {
				return "", errors.New("会话仍在运行")
			}
		}
	case "turn/steer":
		var err error
		params, err = steerParams(params)
		if err != nil {
			return "", err
		}
	case "fuzzyFileSearch", "skills/list":
		key := "roots"
		if method == "skills/list" {
			key = "cwds"
		}
		roots, _ := params[key].([]any)
		// Before a project is selected, discover global skills without borrowing a project's scope.
		if method == "skills/list" && roots != nil && len(roots) == 0 {
			roots = []any{codexHome()}
			params[key] = roots
		}
		if len(roots) != 1 {
			return "", errors.New("请先选择一个项目")
		}
		cwd, _ := roots[0].(string)
		if f, err := os.Stat(cwd); !filepath.IsAbs(cwd) || err != nil || !f.IsDir() {
			return "", errors.New("项目目录不存在或无法访问，请重新选择")
		}
		if method == "fuzzyFileSearch" {
			q, _ := params["query"].(string)
			if q == "" {
				return projectEntries(cwd)
			}
			params["query"] = filepath.FromSlash(q)
		}
	case "thread/fork":
		thread, _ := params["threadId"].(string)
		last, _ := params["lastTurnId"].(string)
		if !referenceID.MatchString(thread) || !referenceID.MatchString(last) {
			return "", errors.New("请选择已保存的消息")
		}
		params = object{"threadId": thread, "lastTurnId": last, "excludeTurns": true, "cwd": params["cwd"], "access": params["access"]}
		fallthrough
	case "thread/start", "thread/resume":
		cwd, _ := params["cwd"].(string)
		if f, err := os.Stat(cwd); !filepath.IsAbs(cwd) || err != nil || !f.IsDir() {
			return "", errors.New("项目目录不存在或无法访问，请重新选择")
		}
		fallthrough
	case "turn/start":
		if err := applyAccess(method, params); err != nil {
			return "", err
		}
	default:
		return "", errors.New("不支持的操作")
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	if method == "thread/start" || method == "thread/resume" || method == "thread/fork" || method == "turn/start" {
		if params["codePawApp"] == true || params["codePawAppGrant"] != nil {
			if err := b.checkCodePawSkill(); err != nil {
				return "", err
			}
		}
		if params["codePawAppContinue"] == true {
			thread, _ := params["threadId"].(string)
			if err := b.checkCodePawChat(thread); err != nil {
				return "", err
			}
		}
		delete(params, "codePawAppContinue")
		var result json.RawMessage
		var err error
		if method == "turn/start" {
			if err := b.prepareRoleTurn(params); err != nil {
				return "", err
			}
			if run, ok := params["codePawTaskRun"]; ok {
				id, _ := run.(string)
				scope, err := b.taskHistoryFor(id)
				if err != nil {
					return "", err
				}
				params["codePawTaskRun"] = scope
			}
			result, err = c.referenceRequest(ctx, method, params)
		} else {
			result, err = b.mcpThread(ctx, c, method, params, mcpSelection)
		}
		if err == nil && method != "turn/start" {
			var res struct{ Thread struct{ ID, Cwd string } }
			if json.Unmarshal(result, &res) == nil {
				b.undo.bind(res.Thread.ID, res.Thread.Cwd)
			}
		}
		return string(result), err
	}
	result, err := c.call(ctx, method, params)
	if err == nil && method == "thread/turns/list" {
		result = b.images.link(result)
	}
	return string(result), err
}

func (b *Board) Reply(id, result string) error {
	c := b.current()
	if c == nil {
		return errors.New("Codex 未连接")
	}
	return c.answer(id, result)
}

func (b *Board) ChooseFolder(ctx context.Context) (string, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Parent: mygo.CallerWindow(ctx), Title: "选择项目文件夹", Directory: true})
	if err != nil || len(paths) == 0 {
		return "", err
	}
	return filepath.Clean(paths[0]), nil
}

func (b *Board) PickTaskFolder(ctx context.Context, read bool) (object, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Parent: mygo.CallerWindow(ctx), Title: "选择任务目录", Directory: true})
	if err != nil || len(paths) == 0 {
		return nil, err
	}
	path := filepath.Clean(paths[0])
	var doc taskDocument
	if read {
		doc, err = b.TaskFolderDocument(path)
		if err != nil {
			return nil, err
		}
	}
	return object{"path": path, "document": doc}, nil
}

func (b *Board) Notify(id, status, title string) error {
	if id == "" || len(id) > 100 {
		return errors.New("通知缺少会话")
	}
	switch status {
	case "已完成", "失败", "等待确认", "待回复", "提醒", "异常", "已中断":
	default:
		return errors.New("未知的通知类型")
	}
	return mygo.NewNotification(mygo.NotificationOptions{
		ID: id, Title: displayName + " · " + status, Body: title,
	}).Show()
}

func codexHome() string {
	home := os.Getenv("CODEX_HOME")
	if home == "" {
		base, _ := os.UserHomeDir()
		home = filepath.Join(base, ".codex")
	}
	return home
}

func main() {
	assets, err := fs.Sub(web, "dist")
	if err != nil {
		log.Fatal(err)
	}
	// MyGo uses this stable name for the default paths and single-instance lock.
	mygo.App.SetName(displayName)
	mygo.App.SetVersion(appVersion.String())
	if len(os.Args) > 1 && os.Args[1] == "--setup-workspace" {
		os.Exit(setupWorkspaceCommand(os.Args[2:]))
	}
	// Opening the shortcut while the board is in the tray should bring back
	// the running tasks. Keep an explicit way to open a second board.
	if runtime.GOOS == "windows" && !slices.Contains(os.Args[1:], "--new-window") && !mygo.App.RequestSingleInstanceLock() {
		return
	}
	board := &Board{images: imageFiles{FS: assets}}
	board.updater.init()
	syncInstallVersion(board.updater.exe)
	mygo.SetFrontend(&board.images)
	mygo.Bind(board)
	mygo.App.WhenReady(func() {
		opts := mygo.WindowOptions{
			Title: displayName, URL: "/", StateKey: "codepaw",
			Width: 1390, Height: 905, MinWidth: 820, MinHeight: 590,
			TitleBarStyle: mygo.TitleBarHidden, TitleBarHeight: 56,
			HideWindowButtons: runtime.GOOS == "windows",
			Page:              mygo.PageOptions{BackgroundThrottling: mygo.ThrottlingOff},
		}
		var w *mygo.Window
		for {
			window, err := board.openMainWindow(opts)
			if err == nil {
				w = window
				break
			}
			resp, e := mygo.Dialog.Message(mygo.MessageOptions{
				Title: displayName, Type: mygo.MessageWarning, Message: "无法打开工作目录",
				Detail: err.Error(), Buttons: []string{"退出", "重试"}, CancelButton: 0,
			})
			if e != nil || resp.Button != 1 {
				mygo.App.Quit()
				return
			}
		}
		if icon, err := fs.ReadFile(assets, "codepaw.png"); err == nil {
			_ = w.SetIcon(icon)
			if runtime.GOOS == "windows" {
				board.tray.install(w, icon)
			}
		}
		w.Page().OnWillNavigate(func(e *mygo.NavigateEvent) { e.PreventDefault() })
		w.Page().OnContextMenu(func(e *mygo.ContextMenuEvent) { e.PreventDefault() })
		mygo.App.OnSecondInstance(func([]string, string) { showBoard(w) })
		mygo.App.OnQuitCanceled(func() {
			board.updater.restarting.Store(false)
			board.moving.Store(false)
		})
		mygo.App.OnNotificationClick(func(id string) {
			showBoard(w)
			line, _ := json.Marshal(object{"method": "codepaw/notification", "params": object{"key": id}})
			_ = updates.Broadcast(string(line))
		})
		w.OnClose(func(e *mygo.CloseEvent) {
			if !e.Quitting && board.tray.shouldHide() {
				e.PreventDefault()
				w.Hide()
				return
			}
			if !board.confirmClose(func(options mygo.MessageOptions) bool {
				showBoard(w)
				options.Parent = w
				resp, err := mygo.Dialog.Message(options)
				return err == nil && resp.Button == 1
			}) {
				e.PreventDefault()
			}
		})
	})
	if err := mygo.App.Run(); err != nil {
		log.Print(err)
	}
	board.updater.shutdown()
	board.skillImports.Range(func(id, _ any) bool {
		board.ReleaseSkillImport(id.(string))
		return true
	})
	board.closeTerminals()
	if c := board.current(); c != nil {
		c.stop()
	}
	board.ports.close()
	board.closeStore()
}

func (b *Board) confirmClose(ask func(mygo.MessageOptions) bool) bool {
	busy, terminals := b.workload()
	if busy == 0 && terminals == 0 {
		return true
	}
	message := "确认退出 " + displayName + "？"
	buttons := []string{"留在面板", "退出应用"}
	if b.moving.Load() {
		message = "立即重启 " + displayName + " 并迁移工作目录？"
		buttons = []string{"稍后重启", "立即重启"}
	} else if b.updater.restarting.Load() {
		message = "立即重启 " + displayName + " 以应用更新？"
		buttons = []string{"稍后重启", "立即重启"}
	}
	var detail string
	if busy > 0 {
		detail = "正在执行的任务会中断，排队的待办将在下次打开时暂停。"
	}
	if terminals > 0 {
		detail += fmt.Sprintf("将关闭 %d 个内置终端及其中的进程。", terminals)
	}
	return ask(mygo.MessageOptions{
		Title: displayName, Type: mygo.MessageWarning, Message: message, Detail: detail,
		Buttons: buttons, CancelButton: 0,
	})
}

func (b *Board) workload() (int, int) {
	busy := int(b.tray.unfinished.Load())
	if c := b.current(); c != nil {
		c.mu.Lock()
		busy = max(busy, len(c.active), len(c.questions))
		c.mu.Unlock()
	}
	return busy, b.terminals.count()
}
