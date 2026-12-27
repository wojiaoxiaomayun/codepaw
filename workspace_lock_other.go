//go:build !windows

package main

import (
	"os"

	"golang.org/x/sys/unix"
)

func workspaceFileBusy(error) bool { return false }

func workspacePathUnchanged(original, resolved string) bool { return original == resolved }

func lockWorkspaceFile(f *os.File, exclusive bool) error {
	mode := unix.LOCK_SH
	if exclusive {
		mode = unix.LOCK_EX
	}
	return unix.Flock(int(f.Fd()), mode|unix.LOCK_NB)
}
