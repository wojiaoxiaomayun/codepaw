package main

import (
	"bytes"
	"encoding/base64"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/tc-hib/winres"
	"golang.org/x/sys/windows"
)

func TestProjectEditor(t *testing.T) {
	appData := t.TempDir()
	t.Setenv("AppData", appData)
	config, err := editorConfigPath()
	mustOK(t, err)
	if config != filepath.Join(appData, "CodePaw", "editors.json") {
		t.Fatalf("unexpected editor config path %q", config)
	}
	dir := t.TempDir()
	exe := filepath.Join(dir, "Code.exe")
	other := filepath.Join(dir, "Other.exe")
	cwd := filepath.Join(dir, "项目 A & B")
	mustOK(t, os.Mkdir(cwd, 0700))
	mustOK(t, os.WriteFile(exe, nil, 0600))
	mustOK(t, os.WriteFile(other, nil, 0600))
	b := new(Board)
	selected, err := b.pickEditor(exe)
	mustOK(t, err)
	if selected.Name != "VS Code" || selected.Icon != "" {
		t.Fatal(selected)
	}
	if _, err = b.pickEditor(cwd); err == nil {
		t.Fatal("directory accepted")
	}
	if err = b.SaveEditors([]projectEditor{{Name: "not selected", Path: other}}); err == nil {
		t.Fatal("unapproved executable accepted")
	}
	if _, err = b.editorCommand(exe, cwd); err == nil {
		t.Fatal("unsaved editor enabled")
	}
	if err = b.SaveEditors([]projectEditor{*selected, *selected}); err == nil {
		t.Fatal("duplicate accepted")
	}
	second, err := b.pickEditor(other)
	mustOK(t, err)
	second.Name = "My Editor"
	want := []projectEditor{*selected, *second}
	mustOK(t, b.SaveEditors(want))
	restored := new(Board)
	got, err := restored.ListEditors()
	mustOK(t, err)
	if !slices.Equal(got, want) {
		t.Fatal(got)
	}
	cmd, err := restored.editorCommand(exe, cwd)
	mustOK(t, err)
	if cmd.Path != exe || !slices.Equal(cmd.Args, []string{exe, cwd}) {
		t.Fatal(cmd.Args)
	}
	if _, err = restored.editorCommand(other, exe); err == nil {
		t.Fatal("file used as project")
	}
	mustOK(t, restored.SaveEditors([]projectEditor{*second}))
	if _, err = b.editorCommand(exe, cwd); err == nil {
		t.Fatal("removed editor launched")
	}
	mustOK(t, os.Remove(other))
	if _, err = b.editorCommand(other, cwd); err == nil {
		t.Fatal("missing editor launched")
	}
}

func TestEditorShortcut(t *testing.T) {
	t.Setenv("AppData", t.TempDir())
	dir := t.TempDir()
	exe := filepath.Join(dir, "Example Editor.exe")
	lnk := filepath.Join(dir, "我的编辑器.lnk")
	// A stand-in editor records its one argument without displaying any windows.
	source := filepath.Join(dir, "editor.go")
	mustOK(t, os.WriteFile(source, []byte(`package main
import "os"
func main() {
  if len(os.Args) != 2 { os.Exit(1) }
  if os.WriteFile("opened.txt", []byte(os.Args[1]), 0600) != nil { os.Exit(2) }
}`), 0600))
	stub := filepath.Join(dir, "stub.exe")
	build := exec.CommandContext(t.Context(), "go", "build", "-ldflags=-H=windowsgui", "-o", stub, source)
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build editor fixture: %v: %s", err, out)
	}
	// Give the EXE and shortcut different artwork so the source is unambiguous.
	art, err := themeAsset("lime-dark", ".ico")
	mustOK(t, err)
	icon, err := winres.LoadICO(bytes.NewReader(art))
	mustOK(t, err)
	var resources winres.ResourceSet
	mustOK(t, resources.SetIcon(winres.ID(1), icon))
	in, err := os.Open(stub)
	mustOK(t, err)
	defer in.Close()
	out, err := os.Create(exe)
	mustOK(t, err)
	mustOK(t, resources.WriteToEXE(out, in))
	mustOK(t, out.Close())
	override, err := cacheIcon(dir, "rose-light")
	mustOK(t, err)
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	mustOK(t, initShell())
	defer windows.CoUninitialize()
	link, err := newLink()
	mustOK(t, err)
	defer link.close()
	mustOK(t, link.setString(slSetPath, exe))
	mustOK(t, link.setIcon(override))
	mustOK(t, link.setString(11, "--other-workspace"))
	mustOK(t, link.save(lnk))
	b := new(Board)
	picked, err := b.pickEditor(lnk)
	mustOK(t, err)
	if picked.Name != "我的编辑器" || longShellPath(picked.Path) != longShellPath(exe) {
		t.Fatal(picked)
	}
	if picked.Icon != editorIcon(exe) || !strings.HasPrefix(picked.Icon, "data:image/png;base64,") {
		t.Fatal("shortcut did not use the executable icon")
	}
	data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(picked.Icon, "data:image/png;base64,"))
	mustOK(t, err)
	img, err := png.Decode(bytes.NewReader(data))
	mustOK(t, err)
	_, _, _, center := img.At(16, 16).RGBA()
	_, _, _, corner := img.At(0, 0).RGBA()
	if img.Bounds().Dx() != 32 || img.Bounds().Dy() != 32 || center == 0 || corner != 0 {
		t.Fatal("incorrect icon size or transparency")
	}
	mustOK(t, b.SaveEditors([]projectEditor{*picked}))
	stored, err := readEditors()
	mustOK(t, err)
	if len(stored) != 1 || stored[0].Icon != "" {
		t.Fatal("icon stored in settings")
	}
	reloaded, err := new(Board).ListEditors()
	mustOK(t, err)
	if len(reloaded) != 1 || reloaded[0].Icon != picked.Icon {
		t.Fatal("icon missing on reload")
	}
	project := filepath.Join(dir, "项目 A & B")
	mustOK(t, os.Mkdir(project, 0700))
	mustOK(t, b.OpenInEditor(picked.Path, project))
	deadline := time.Now().Add(8 * time.Second)
	for {
		got, err := os.ReadFile(filepath.Join(dir, "opened.txt"))
		if err == nil && string(got) == project {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("editor argument: got %q, want %q (%v)", got, project, err)
		}
		time.Sleep(20 * time.Millisecond)
	}
	invalid := filepath.Join(dir, "folder.lnk")
	mustOK(t, link.setString(slSetPath, dir))
	mustOK(t, link.save(invalid))
	if _, err = editorExecutable(invalid); err == nil {
		t.Fatal("non-executable shortcut accepted")
	}
}
