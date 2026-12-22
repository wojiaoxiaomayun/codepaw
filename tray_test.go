package main

import (
	"testing"

	"github.com/egoist/mygo"
)

func TestCloseToTrayRequiresVisibleIcon(t *testing.T) {
	b := &Board{}
	if b.TrayState(true, 2, 1, 4) || b.tray.shouldHide() || b.tray.unfinished.Load() != 7 {
		t.Fatal("without a tray, closing must still reach the exit confirmation")
	}
	b.tray.icon.Store(new(mygo.Tray))
	if b.tray.shouldHide() {
		t.Fatal("disabled tray intercepted close")
	}
	b.tray.enabled.Store(true)
	if !b.tray.shouldHide() {
		t.Fatal("close should hide the window")
	}
	b.tray.quitting.Store(true)
	if b.tray.shouldHide() {
		t.Fatal("explicit quit must reach the exit confirmation")
	}
	b.tray.quitting.Store(false)
	if !b.tray.shouldHide() {
		t.Fatal("cancelling quit must restore the tray close action")
	}
}
