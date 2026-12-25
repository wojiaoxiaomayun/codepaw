package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/egoist/mygo"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

type projectEditor struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Icon string `json:"icon,omitempty"`
}

// Resolve a shortcut once at selection time. Never run a shell command or
// forward the shortcut's arguments (which might open a different workspace).
func editorExecutable(path string) (string, error) {
	if strings.EqualFold(filepath.Ext(path), ".lnk") {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		if err := initShell(); err != nil {
			return "", err
		}
		defer windows.CoUninitialize()
		link, err := newLink()
		if err != nil {
			return "", err
		}
		defer link.close()
		if err := link.load(path); err != nil {
			return "", errors.New("无法读取此快捷方式，请直接选择编辑器的 EXE 文件")
		}
		target, err := link.target()
		if err != nil || target == "" {
			return "", errors.New("无法识别快捷方式的目标，请直接选择编辑器的 EXE 文件")
		}
		path, err = registry.ExpandString(target)
		if err != nil {
			return "", err
		}
	}
	path = filepath.Clean(path)
	if !filepath.IsAbs(path) || !strings.EqualFold(filepath.Ext(path), ".exe") {
		return "", errors.New("请选择编辑器的 EXE 文件，或指向 EXE 的桌面快捷方式")
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return "", errors.New("找不到编辑器程序，请重新选择")
	}
	return path, nil
}

func (b *Board) ChooseEditor(ctx context.Context) (*projectEditor, error) {
	desktop, _ := windows.KnownFolderPath(windows.FOLDERID_Desktop, 0)
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent: mygo.CallerWindow(ctx), Title: "选择编辑器程序或桌面快捷方式", DefaultPath: desktop,
		Filters: []mygo.FileFilter{{Name: "编辑器程序和快捷方式", Extensions: []string{"exe", "lnk"}}},
	})
	if err != nil || len(paths) == 0 {
		return nil, err
	}
	return b.pickEditor(paths[0])
}

func (b *Board) pickEditor(selection string) (*projectEditor, error) {
	path, err := editorExecutable(selection)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSuffix(filepath.Base(selection), filepath.Ext(selection))
	if strings.EqualFold(name, "Code") {
		name = "VS Code"
	}
	editor := &projectEditor{Name: name, Path: path, Icon: editorIcon(path)}
	b.editorMu.Lock()
	defer b.editorMu.Unlock()
	if b.pickedEditors == nil {
		b.pickedEditors = make(map[string]bool)
	}
	b.pickedEditors[path] = true
	return editor, nil
}

func editorConfigPath() (string, error) {
	root, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(root, displayName, "editors.json"), nil
}

func (b *Board) ListEditors() ([]projectEditor, error) {
	list, err := readEditors()
	if err != nil {
		return nil, err
	}
	for i := range list {
		list[i].Icon = editorIcon(list[i].Path)
	}
	return list, nil
}

func readEditors() ([]projectEditor, error) {
	file, err := editorConfigPath()
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(file)
	if os.IsNotExist(err) {
		return []projectEditor{}, nil
	}
	if err != nil {
		return nil, err
	}
	var list []projectEditor
	if err := json.Unmarshal(data, &list); err != nil {
		return nil, errors.New("无法读取编辑器配置，请检查 " + file)
	}
	return list, nil
}

func (b *Board) SaveEditors(editors []projectEditor) error {
	return b.saveEditors(editors, false)
}

// AppSaveEditors accepts only the list bound to the active app request.
func (b *Board) AppSaveEditors(id, grant string) error {
	params, err := b.appInputs(id, grant, "settings", "set_editors")
	if err != nil {
		return err
	}
	list, ok := params["editors"].([]any)
	if !ok {
		return errors.New("编辑器列表无效")
	}
	editors := make([]projectEditor, 0, len(list))
	for _, item := range list {
		row, _ := item.(object)
		name, _ := row["name"].(string)
		path, _ := row["path"].(string)
		editors = append(editors, projectEditor{Name: name, Path: path})
	}
	return b.saveEditors(editors, true)
}

func (b *Board) saveEditors(editors []projectEditor, fromApp bool) error {
	b.editorMu.Lock()
	defer b.editorMu.Unlock()
	current, err := readEditors()
	if err != nil {
		return err
	}
	allowed := make(map[string]bool)
	for _, e := range current {
		allowed[e.Path] = true
	}
	seen := make(map[string]bool)
	for i, e := range editors {
		if !allowed[e.Path] && fromApp {
			path, err := editorExecutable(e.Path)
			if err != nil {
				return err
			}
			e.Path = path
			editors[i].Path = path
		} else if !allowed[e.Path] && !b.pickedEditors[e.Path] {
			return errors.New("请通过文件选择窗口添加编辑器")
		}
		key := strings.ToLower(e.Path)
		if seen[key] {
			return errors.New("已添加此编辑器")
		}
		seen[key] = true
		editors[i].Icon = "" // Only the name and executable path belong in editors.json.
		editors[i].Name = strings.TrimSpace(e.Name)
		if editors[i].Name == "" {
			return errors.New("请填写编辑器名称")
		}
	}
	file, err := editorConfigPath()
	if err != nil {
		return err
	}
	data, err := json.MarshalIndent(editors, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(file), "editors-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if err := errors.Join(err, f.Close()); err != nil {
		return err
	}
	if err := os.Rename(f.Name(), file); err != nil {
		return err
	}
	b.pickedEditors = nil
	return nil
}

func (b *Board) editorCommand(editorPath, cwd string) (*exec.Cmd, error) {
	path, err := projectDirectory(cwd)
	if err != nil {
		return nil, err
	}
	list, err := readEditors()
	if err != nil {
		return nil, err
	}
	for _, editor := range list {
		if editor.Path != editorPath {
			continue
		}
		if !strings.EqualFold(filepath.Ext(editor.Path), ".exe") {
			break
		}
		executable, err := editorExecutable(editor.Path)
		if err != nil {
			return nil, err
		}
		cmd := exec.Command(executable, path)
		cmd.Dir = filepath.Dir(executable)
		return cmd, nil
	}
	return nil, errors.New("编辑器未配置，请重新选择")
}

func (b *Board) OpenInEditor(editorPath, cwd string) error {
	cmd, err := b.editorCommand(editorPath, cwd)
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("无法启动编辑器：%w", err)
	}
	return cmd.Process.Release()
}
