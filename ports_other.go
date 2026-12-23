//go:build !windows

package main

import "os"

type portTracker struct{}

func (*portTracker) attach(*os.Process) error                         { return nil }
func (*portTracker) attachTerminal(string, string, *os.Process) error { return nil }
func (*portTracker) terminalExited(string)                            {}
func (*portTracker) stopCommand(string)                               {}
func (*portTracker) monitor(*client)                                  {}
func (*portTracker) close()                                           {}
