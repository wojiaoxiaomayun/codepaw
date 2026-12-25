//go:build !windows

package main

import "github.com/egoist/mygo"

func openHTML(uri string) error {
	return mygo.Shell.OpenExternal(uri)
}
