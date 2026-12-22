// Package the rendered mark for Explorer, shortcuts and the Windows taskbar.
package main

import (
	"flag"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strings"

	"codepaw/internal/version"
	"github.com/nfnt/resize"
	"github.com/tc-hib/winres"
	winver "github.com/tc-hib/winres/version"
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}
func readPNG(source string) image.Image {
	src, err := os.Open(source)
	check(err)
	defer src.Close()
	img, err := png.Decode(src)
	check(err)
	return img
}

func writeIcon(img image.Image, target string) *winres.Icon {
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
			writeIcon(readPNG(path), strings.TrimSuffix(path, ".png")+".ico")
		}
		return
	}

	check(os.MkdirAll("build", 0755))
	// Downsample the full-size artwork once before packaging the shell icons.
	mark := resize.Resize(256, 256, readPNG("tools/icon/kitten.png"), resize.Lanczos3)
	file, err := os.Create("public/codepaw.png")
	check(err)
	check(png.Encode(file, mark))
	check(file.Close())
	icon := writeIcon(mark, "build/CodePaw.ico")

	var res winres.ResourceSet
	check(res.SetIcon(winres.ID(1), icon))
	data, err := os.ReadFile("package.json")
	check(err)
	v := version.FromPackage(data)
	number := [4]uint16{v[0], v[1], v[2], 0}
	info := winver.Info{FileVersion: number, ProductVersion: number}
	info.Set(0, winver.ProductName, "CodePaw")
	info.Set(0, winver.FileDescription, "CodePaw")
	info.Set(0, winver.InternalName, "CodePaw")
	info.Set(0, winver.OriginalFilename, "CodePaw.exe")
	info.Set(0, winver.FileVersion, v.String())
	info.Set(0, winver.ProductVersion, v.String())
	res.SetVersionInfo(info)
	out, err := os.Create("board_windows_amd64.syso")
	check(err)
	check(res.WriteObject(out, winres.ArchAMD64))
	check(out.Close())
}
