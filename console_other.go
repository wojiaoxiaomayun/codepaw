//go:build !windows

package main

import (
	"errors"
	"os/exec"
)

func hideConsole(cmd *exec.Cmd) {}

func syncInstallVersion(string) {}

func terminalShell() (string, error) {
	return "", errors.New("内置终端需要 Windows")
}
