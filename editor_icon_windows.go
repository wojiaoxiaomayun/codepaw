package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"path/filepath"
	"runtime"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	extractIconEx = windows.NewLazySystemDLL("shell32.dll").NewProc("ExtractIconExW")
	drawIconEx    = windows.NewLazySystemDLL("user32.dll").NewProc("DrawIconEx")
	destroyIcon   = windows.NewLazySystemDLL("user32.dll").NewProc("DestroyIcon")
	gdi32         = windows.NewLazySystemDLL("gdi32.dll")
	createDC      = gdi32.NewProc("CreateCompatibleDC")
	deleteDC      = gdi32.NewProc("DeleteDC")
	createDIB     = gdi32.NewProc("CreateDIBSection")
	selectObject  = gdi32.NewProc("SelectObject")
	deleteObject  = gdi32.NewProc("DeleteObject")
	gdiFlush      = gdi32.NewProc("GdiFlush")
)

// Always use the executable's first icon, without shell overlays or shortcut artwork.
// Missing resources must not prevent an editor from being configured or opened.
func editorIcon(path string) string {
	if !filepath.IsAbs(path) || !strings.EqualFold(filepath.Ext(path), ".exe") {
		return ""
	}
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return ""
	}
	var icon uintptr
	n, _, _ := extractIconEx.Call(uintptr(unsafe.Pointer(name)), 0, uintptr(unsafe.Pointer(&icon)), 0, 1)
	if n != 1 || icon == 0 {
		return ""
	}
	defer destroyIcon.Call(icon)
	img := renderEditorIcon(icon)
	var buf bytes.Buffer
	if img == nil || png.Encode(&buf, img) != nil {
		return ""
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}

func renderEditorIcon(icon uintptr) *image.RGBA {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	dc, _, _ := createDC.Call(0)
	if dc == 0 {
		return nil
	}
	defer deleteDC.Call(dc)

	// Draw onto black and white to recover alpha for both modern icons and legacy masks.
	const size, diNormal = 32, 3
	const stride = size * size * 4
	header := struct { // BITMAPINFOHEADER, top-down 32-bit BGRA
		size          uint32
		width, height int32
		planes, bits  uint16
		rest          [6]uint32
	}{size: 40, width: size, height: -2 * size, planes: 1, bits: 32}
	var pixels *[2 * stride]byte
	bitmap, _, _ := createDIB.Call(dc, uintptr(unsafe.Pointer(&header)), 0, uintptr(unsafe.Pointer(&pixels)), 0, 0)
	if bitmap == 0 {
		return nil
	}
	defer deleteObject.Call(bitmap)
	previous, _, _ := selectObject.Call(dc, bitmap)
	if previous == 0 || pixels == nil {
		return nil
	}
	defer selectObject.Call(dc, previous)
	black, white := pixels[:stride], pixels[stride:]
	clear(black)
	for i := range white {
		white[i] = 255
	}
	for _, y := range []uintptr{0, size} {
		if ok, _, _ := drawIconEx.Call(dc, 0, y, icon, size, size, 0, 0, diNormal); ok == 0 {
			return nil
		}
	}
	gdiFlush.Call()
	img := image.NewRGBA(image.Rect(0, 0, size, size))
	for i := 0; i < stride; i += 4 {
		a := byte(255 - max(0, int(white[i])-int(black[i])))
		img.Pix[i], img.Pix[i+1], img.Pix[i+2], img.Pix[i+3] = min(black[i+2], a), min(black[i+1], a), min(black[i], a), a
	}
	return img
}
