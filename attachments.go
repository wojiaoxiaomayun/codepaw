package main

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/egoist/mygo"
)

// Only the native picker can supply files to read. The WebView never passes
// arbitrary paths for the app to open, including when editing message history.
type pickedAttachment struct {
	Path string `json:"path"`
	Data []byte `json:"data,omitempty"`
}

func (b *Board) ChooseAttachments(ctx context.Context, textExtensions []string) ([]pickedAttachment, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent: mygo.CallerWindow(ctx), Title: "添加文件", Multiple: true,
	})
	if err != nil {
		return nil, err
	}
	return pickedAttachments(paths, textExtensions), nil
}

func (b *Board) ClipboardFiles() ([]string, error) {
	return mygo.Clipboard.ReadFiles()
}

func pickedAttachments(paths, textExtensions []string) []pickedAttachment {
	// Return one extra entry so the composer can report its eight-file limit.
	files := make([]pickedAttachment, min(len(paths), 9))
	remaining, textLeft := int64(12<<20), int64(128<<10)
	for i := range files {
		path := paths[i]
		files[i].Path = path
		if i >= 8 || !filepath.IsAbs(path) || strings.HasPrefix(path, `\\`) {
			continue
		}
		ext := strings.ToLower(filepath.Ext(path))
		text := imageTypes[ext] == ""
		limit := remaining
		if text {
			if !slices.Contains(textExtensions, strings.TrimPrefix(ext, ".")) {
				continue
			}
			limit = min(limit, textLeft)
		}
		info, err := os.Lstat(path)
		if err != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > limit {
			continue
		}
		f, err := os.Open(path)
		if err != nil {
			continue
		}
		data, err := io.ReadAll(io.LimitReader(f, limit+1))
		f.Close()
		if err == nil && int64(len(data)) == info.Size() {
			files[i].Data = data
			remaining -= info.Size()
			if text {
				textLeft -= info.Size()
			}
		}
	}
	return files
}
