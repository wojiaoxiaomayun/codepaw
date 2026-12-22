package main

import (
	"fmt"
	"log"
	"sync/atomic"

	"github.com/egoist/mygo"
)

type boardTray struct {
	icon       atomic.Pointer[mygo.Tray]
	enabled    atomic.Bool
	quitting   atomic.Bool
	unfinished atomic.Int64
}

func showBoard(w *mygo.Window) {
	if w.IsMinimized() {
		w.Restore()
	}
	w.Show()
	w.Focus()
}

func (t *boardTray) shouldHide() bool {
	return t.icon.Load() != nil && t.enabled.Load() && !t.quitting.Load()
}

func (t *boardTray) install(w *mygo.Window, icon []byte) {
	show := func() { showBoard(w) }
	menu := mygo.NewMenu([]*mygo.MenuItem{
		{Label: "打开 " + displayName, Click: func(*mygo.MenuItem, *mygo.Window) { show() }},
		{Label: "查看 Todos", Click: func(*mygo.MenuItem, *mygo.Window) {
			show()
			_ = updates.Broadcast(`{"method":"codepaw/todos"}`)
		}},
		mygo.Separator(),
		{Label: "退出应用", Click: func(*mygo.MenuItem, *mygo.Window) { mygo.App.Quit() }},
	})
	tray, err := mygo.NewTray(mygo.TrayOptions{Icon: icon, ToolTip: displayName, Menu: menu})
	if err != nil {
		log.Printf("无法创建托盘图标: %v", err)
		return
	}
	tray.OnClick(show)
	t.icon.Store(tray)
	t.enabled.Store(true)
	mygo.App.OnBeforeQuit(func(*mygo.QuitEvent) { t.quitting.Store(true) })
	mygo.App.OnQuitCanceled(func() { t.quitting.Store(false) })
	w.OnClosed(func() {
		t.icon.Store(nil)
		tray.Destroy()
	})
}

func (b *Board) TrayState(enabled bool, running, waiting, queued int) bool {
	t := &b.tray
	t.unfinished.Store(int64(running + waiting + queued))
	icon := t.icon.Load()
	if icon == nil {
		return false
	}
	if t.enabled.Swap(enabled) != enabled {
		icon.SetVisible(enabled)
	}
	if enabled {
		tip := displayName
		if running+waiting+queued > 0 {
			tip += fmt.Sprintf(" · 运行 %d · 待处理 %d · 排队 %d", running, waiting, queued)
		}
		icon.SetToolTip(tip)
	}
	return true
}
