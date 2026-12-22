package main

import (
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows/registry"
)

const uninstallKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\CodePaw`

// In-place updates replace the EXE without running Setup. Only the registered
// copy should update the version shown in Windows Installed apps.
func syncInstallVersion(exe string) {
	if exe == "" {
		return
	}
	k, err := registry.OpenKey(registry.CURRENT_USER, uninstallKey, registry.QUERY_VALUE|registry.SET_VALUE|registry.WOW64_64KEY)
	if err != nil {
		return
	}
	defer k.Close()
	dir, _, err := k.GetStringValue("InstallLocation")
	if err != nil || !filepath.IsAbs(dir) || !strings.EqualFold(filepath.Join(dir, "CodePaw.exe"), exe) {
		return
	}
	if version, _, _ := k.GetStringValue("DisplayVersion"); version != appVersion.String() {
		_ = k.SetStringValue("DisplayVersion", appVersion.String())
	}
}
