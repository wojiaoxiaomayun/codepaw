package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

type projectCommand struct {
	Dir     string            `json:"dir"`
	Command string            `json:"command"`
	Env     map[string]string `json:"env"`
}

var commandEnvKey = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]*$`)

func commandDirectory(cwd, dir string) (string, string, error) {
	project, err := projectDirectory(cwd)
	if err != nil {
		return "", "", err
	}
	dir = filepath.Clean(dir)
	if !filepath.IsLocal(dir) {
		return "", "", errors.New("工作目录须为项目内的相对路径")
	}
	root, err := os.OpenRoot(project)
	if err != nil {
		return "", "", err
	}
	defer root.Close()
	if info, err := root.Stat(dir); err != nil || !info.IsDir() {
		return "", "", errors.New("工作目录不存在或不在项目内")
	}
	return project, filepath.Join(project, dir), nil
}

func (b *Board) CommandStart(cwd string, task projectCommand) (string, error) {
	project, path, err := commandDirectory(cwd, task.Dir)
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(task.Command) == "" || strings.ContainsRune(task.Command, 0) {
		return "", errors.New("请输入有效的 PowerShell 命令")
	}
	keys := make(map[string]bool)
	for k, v := range task.Env {
		key := strings.ToUpper(k)
		if !commandEnvKey.MatchString(k) || strings.ContainsRune(v, 0) || keys[key] {
			return "", errors.New("环境变量名无效或重复")
		}
		keys[key] = true
	}
	return b.startTerminal(project, path, 96, 25, &task)
}

func (b *Board) CommandRead(ctx context.Context, id string) (terminalChunk, error) {
	return b.readTerminal(ctx, id)
}

type projectScripts struct {
	Manager string            `json:"manager"`
	Scripts map[string]string `json:"scripts"`
}

// Discovery only reads the manifest. Never evaluate project code or use
// an executable name supplied by the packageManager field.
func (b *Board) ProjectScripts(cwd, dir string) (projectScripts, error) {
	var result projectScripts
	_, path, err := commandDirectory(cwd, dir)
	if err != nil {
		return result, err
	}
	root, err := os.OpenRoot(path)
	if err != nil {
		return result, err
	}
	defer root.Close()
	f, err := root.Open("package.json")
	if err != nil {
		return result, errors.New("在该目录中找不到可读取的 package.json")
	}
	defer f.Close()
	const limit = 2 << 20
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || len(data) > limit {
		return result, errors.New("package.json 读取失败或超过 2 MB")
	}
	var manifest struct {
		PackageManager string
		Scripts        map[string]string
	}
	if json.Unmarshal(bytes.TrimPrefix(data, []byte{0xef, 0xbb, 0xbf}), &manifest) != nil {
		return result, errors.New("无法解析 package.json 中的脚本")
	}
	result.Scripts = manifest.Scripts
	manager, _, _ := strings.Cut(manifest.PackageManager, "@")
	switch manager {
	case "pnpm", "yarn", "npm", "bun":
		result.Manager = manager
	default:
		result.Manager = "npm"
		for _, lock := range []struct{ file, name string }{
			{"pnpm-lock.yaml", "pnpm"}, {"yarn.lock", "yarn"}, {"bun.lock", "bun"}, {"bun.lockb", "bun"},
		} {
			if _, err := root.Stat(lock.file); err == nil {
				result.Manager = lock.name
				break
			}
		}
	}
	return result, nil
}
