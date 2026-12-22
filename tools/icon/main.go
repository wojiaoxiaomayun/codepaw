// Package the rendered mark for Explorer, shortcuts and the Windows taskbar.
package main

import (
	"flag"
	"image/png"
	"os"
	"path/filepath"
	"strings"

	"codex-board/internal/version"
	"github.com/tc-hib/winres"
	winver "github.com/tc-hib/winres/version"
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}
func writeIcon(source, target string) *winres.Icon {
	src, err := os.Open(source)
	check(err)
	img, err := png.Decode(src)
	check(err)
	check(src.Close())

	icon, err := winres.NewIconFromResizedImage(img, []int{16, 20, 24, 32, 40, 48, 64, 96, 128, 256})
	check(err)
	file, err := os.Create(target)
	check(err)
	check(icon.SaveICO(file))
	check(file.Close())
	return icon
}

func main() {
	themes := flag.Bool("themes", false, "package the desktop theme variants")
	flag.Parse()
	if *themes {
		files, err := filepath.Glob("dist/icons/*.png")
		check(err)
		for _, path := range files {
			writeIcon(path, strings.TrimSuffix(path, ".png")+".ico")
		}
		return
	}

	check(os.MkdirAll("build", 0755))
	icon := writeIcon("public/board.png", "build/CodexBoard.ico")

	var res winres.ResourceSet
	check(res.SetIcon(winres.ID(1), icon))
	data, err := os.ReadFile("package.json")
	check(err)
	v := version.FromPackage(data)
	number := [4]uint16{v[0], v[1], v[2], 0}
	info := winver.Info{FileVersion: number, ProductVersion: number}
	info.Set(0, winver.ProductName, "Codex Board")
	info.Set(0, winver.FileDescription, "Codex Board")
	info.Set(0, winver.FileVersion, v.String())
	info.Set(0, winver.ProductVersion, v.String())
	res.SetVersionInfo(info)
	out, err := os.Create("board_windows_amd64.syso")
	check(err)
	check(res.WriteObject(out, winres.ArchAMD64))
	check(out.Close())
}
