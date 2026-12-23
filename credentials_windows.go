package main

import (
	"golang.org/x/sys/windows"
	"unsafe"
)

func protectCredential(data []byte, decode bool) ([]byte, error) {
	in := windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}
	var out windows.DataBlob
	var err error
	if decode {
		err = windows.CryptUnprotectData(&in, nil, nil, 0, nil, 1, &out)
	} else {
		err = windows.CryptProtectData(&in, nil, nil, 0, nil, 1, &out)
	}
	if err != nil {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	value := unsafe.Slice(out.Data, int(out.Size))
	defer clear(value)
	return append([]byte(nil), value...), nil
}
