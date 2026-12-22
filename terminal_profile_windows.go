package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"

	"github.com/tidwall/pretty"
	"golang.org/x/sys/windows/registry"
)

const windowsPowerShellGUID = "{61c54bbd-c2c6-5271-96e7-009a87ff44bf}"

type wtProfile struct {
	GUID, Name, Commandline string
	Font                    struct {
		Face string
		Size float64
	}
	CursorShape, Foreground, Background, CursorColor, SelectionBackground string
	ColorScheme                                                           json.RawMessage
}

type wtSettings struct {
	DefaultProfile string
	Profiles       struct {
		Defaults wtProfile
		List     []json.RawMessage
	}
	Schemes []map[string]string
}

func readTerminalJSON(path string, out any) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, 4<<20))
	if err != nil {
		return false
	}
	data = bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))
	return json.Unmarshal(pretty.SpecInPlace(data), out) == nil
}

func terminalSettings() (wtProfile, []map[string]string) {
	root := os.Getenv("LOCALAPPDATA")
	if filepath.IsAbs(root) {
		for _, dir := range []string{
			"Packages/Microsoft.WindowsTerminal_8wekyb3d8bbwe/LocalState",
			"Microsoft/Windows Terminal",
			"Packages/Microsoft.WindowsTerminalPreview_8wekyb3d8bbwe/LocalState",
		} {
			var s wtSettings
			if !readTerminalJSON(filepath.Join(root, dir, "settings.json"), &s) {
				continue
			}
			for _, raw := range s.Profiles.List {
				p := s.Profiles.Defaults
				if json.Unmarshal(raw, &p) == nil && s.DefaultProfile != "" &&
					(strings.EqualFold(p.GUID, s.DefaultProfile) || strings.EqualFold(p.Name, s.DefaultProfile)) {
					return p, s.Schemes
				}
			}
			p := s.Profiles.Defaults
			p.GUID = s.DefaultProfile
			return p, s.Schemes
		}
	}
	return wtProfile{}, nil
}

// Choose only between known PowerShell binaries. Never execute a command line
// or change to a starting directory supplied by a Windows Terminal profile.
func (p wtProfile) windowsPowerShell() bool {
	line := strings.TrimSpace(p.Commandline)
	if line != "" {
		name, _, _ := strings.Cut(line, " ")
		if strings.HasPrefix(line, "\"") {
			name, _, _ = strings.Cut(line[1:], "\"")
		}
		return strings.TrimSuffix(strings.ToLower(filepath.Base(name)), ".exe") == "powershell"
	}
	return strings.EqualFold(p.GUID, windowsPowerShellGUID) || strings.EqualFold(p.Name, "Windows PowerShell")
}

func terminalShell() (string, error) {
	profile, _ := terminalSettings()
	system := filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	info, err := os.Stat(system)
	hasSystem := filepath.IsAbs(system) && err == nil && info.Mode().IsRegular()
	if hasSystem && profile.windowsPowerShell() {
		return system, nil
	}
	if path, err := exec.LookPath("pwsh.exe"); err == nil && filepath.IsAbs(path) {
		return path, nil
	}
	if hasSystem {
		return system, nil
	}
	return "", errors.New("未找到 PowerShell")
}

// The installed Terminal package ships the built-in palettes in defaults.json.
var terminalPalettes = sync.OnceValue(func() []map[string]string {
	const packages = "Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages"
	root, err := registry.OpenKey(registry.CURRENT_USER, packages, registry.ENUMERATE_SUB_KEYS)
	if err != nil {
		return nil
	}
	defer root.Close()
	names, _ := root.ReadSubKeyNames(-1)
	for _, name := range names {
		if !strings.HasPrefix(name, "Microsoft.WindowsTerminal_") && !strings.HasPrefix(name, "Microsoft.WindowsTerminalPreview_") {
			continue
		}
		key, err := registry.OpenKey(root, name, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		dir, _, _ := key.GetStringValue("PackageRootFolder")
		key.Close()
		var defaults struct{ Schemes []map[string]string }
		if filepath.IsAbs(dir) && readTerminalJSON(filepath.Join(dir, "defaults.json"), &defaults) {
			return defaults.Schemes
		}
	}
	return nil
})

var terminalColor = regexp.MustCompile("^#[0-9a-fA-F]{6}$")

func (p wtProfile) colors(schemes []map[string]string, name string) map[string]string {
	colors := make(map[string]string)
	set := func(key, value string) {
		if terminalColor.MatchString(value) {
			colors[key] = value
		}
	}
	if name != "" {
		for _, palette := range schemes {
			if !strings.EqualFold(name, palette["name"]) {
				continue
			}
			for _, key := range strings.Fields("foreground background selectionBackground black red green yellow blue cyan white brightBlack brightRed brightGreen brightYellow brightBlue brightCyan brightWhite") {
				set(key, palette[key])
			}
			set("magenta", palette["purple"])
			set("brightMagenta", palette["brightPurple"])
			set("cursor", palette["cursorColor"])
			break
		}
	}
	set("background", p.Background)
	set("foreground", p.Foreground)
	set("cursor", p.CursorColor)
	set("selectionBackground", p.SelectionBackground)
	return colors
}

// Expose only the presentation options that xterm can use.
type terminalStyle struct {
	Font   string            `json:"font"`
	Size   float64           `json:"size"`
	Cursor string            `json:"cursor"`
	Light  map[string]string `json:"light"`
	Dark   map[string]string `json:"dark"`
}

func (b *Board) TerminalStyle() terminalStyle {
	p, schemes := terminalSettings()
	var names struct{ Light, Dark string }
	var single string
	if json.Unmarshal(p.ColorScheme, &single) == nil {
		names.Light, names.Dark = single, single
	} else {
		_ = json.Unmarshal(p.ColorScheme, &names)
	}
	if names.Light != "" || names.Dark != "" {
		schemes = append(schemes, terminalPalettes()...)
	}
	return terminalStyle{
		Font: p.Font.Face, Size: p.Font.Size, Cursor: p.CursorShape,
		Light: p.colors(schemes, names.Light), Dark: p.colors(schemes, names.Dark),
	}
}
