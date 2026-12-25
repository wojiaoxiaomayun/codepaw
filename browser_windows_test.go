package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDefaultBrowser(t *testing.T) {
	// Check the actual system association without opening a desktop window.
	browser, err := defaultBrowser()
	if err != nil {
		t.Skip(err)
	}
	info, err := os.Stat(browser)
	if err != nil || !info.Mode().IsRegular() || !filepath.IsAbs(browser) {
		t.Fatalf("invalid default browser %q: %v", browser, err)
	}
	t.Logf("resolved default browser %s", filepath.Base(browser))
}
