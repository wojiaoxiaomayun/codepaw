package main

import (
	"context"
	"errors"
	"strings"

	"github.com/egoist/mygo"
)

// Only the bundled palette is addressable from the webview.
func themeAsset(key, ext string) ([]byte, error) {
	if key == "" || len(key) > 40 || strings.ContainsAny(key, `./\`) {
		return nil, errors.New("无效的图标主题")
	}
	return web.ReadFile("dist/icons/" + key + ext)
}

// WindowIcon follows the live preview without touching any shortcuts.
func (b *Board) WindowIcon(ctx context.Context, key string) error {
	data, err := themeAsset(key, ".png")
	if err != nil {
		return err
	}
	window := mygo.CallerWindow(ctx)
	if window == nil {
		return errors.New("找不到当前窗口")
	}
	// The caption buttons now sit over the board's own background.
	theme := mygo.ThemeDark
	if strings.HasSuffix(key, "-light") {
		theme = mygo.ThemeLight
	}
	window.SetWindowButtonsTheme(theme)
	if tray := b.tray.icon.Load(); tray != nil {
		_ = tray.SetIcon(data, false)
	}
	return window.SetIcon(data)
}
