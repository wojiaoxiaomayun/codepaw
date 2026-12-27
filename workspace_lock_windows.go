package main

import (
	"errors"
	"os"
	"strings"

	"golang.org/x/sys/windows"
)

// EvalSymlinks expands DOS 8.3 names as well as resolving junctions.
// Expand only short names for the comparison so a redirected path still fails.
func workspacePathUnchanged(original, resolved string) bool {
	return strings.EqualFold(longShellPath(original), resolved)
}

func workspaceFileBusy(err error) bool {
	return errors.Is(err, windows.ERROR_SHARING_VIOLATION) || errors.Is(err, windows.ERROR_LOCK_VIOLATION)
}

func lockWorkspaceFile(f *os.File, exclusive bool) error {
	flags := uint32(windows.LOCKFILE_FAIL_IMMEDIATELY)
	if exclusive {
		flags |= windows.LOCKFILE_EXCLUSIVE_LOCK
	}
	return windows.LockFileEx(windows.Handle(f.Fd()), flags, 0, 1, 0, &windows.Overlapped{})
}
