//go:build !windows

package main

import "os"

type portTracker struct{}

func (*portTracker) attach(*os.Process) error { return nil }
func (*portTracker) monitor(*client)          {}
func (*portTracker) close()                   {}
