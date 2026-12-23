//go:build !windows

package main

import "errors"

func protectCredential([]byte, bool) ([]byte, error) {
	return nil, errors.New("凭据功能需要 Windows")
}
