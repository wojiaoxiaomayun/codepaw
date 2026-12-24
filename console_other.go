//go:build !windows

package main

import (
	"errors"
	"os/exec"
)

func hideConsole(cmd *exec.Cmd) {}

func desktopCodex(path string) (string, error) {
	if path != "" {
		return path, nil
	}
	return "", errors.New("找不到 Codex，请安装 Codex CLI 并加入 PATH")
}

func syncInstallVersion(string) {}

func terminalShell() (string, error) {
	return "", errors.New("内置终端需要 Windows")
}
