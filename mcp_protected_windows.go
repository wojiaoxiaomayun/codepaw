package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Keep the entire connection together so an edit cannot redirect stored
// environment variables or headers to a different executable or host.
func mcpDPAPI(id string, data []byte, protect bool) ([]byte, error) {
	if len(data) == 0 {
		return nil, errors.New("MCP 连接配置为空")
	}
	entropy := []byte("CodePaw.MCP." + id)
	extra := windows.DataBlob{Size: uint32(len(entropy)), Data: &entropy[0]}
	input := windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}
	var output windows.DataBlob
	var err error
	if protect {
		err = windows.CryptProtectData(&input, nil, &extra, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &output)
	} else {
		err = windows.CryptUnprotectData(&input, nil, &extra, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &output)
	}
	if err != nil {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(output.Data)))
	buf := unsafe.Slice(output.Data, output.Size)
	defer clear(buf)
	return append([]byte(nil), buf...), nil
}

func protectMCPConnection(r *resource, def object) error {
	raw, err := json.Marshal(def)
	if err != nil {
		return err
	}
	defer clear(raw)
	encrypted, err := mcpDPAPI(r.ID, raw, true)
	if err != nil {
		return errors.New("Windows 无法加密 MCP 配置，未导入")
	}
	m := r.MCP
	r.MCP = &mcpSpec{Transport: m.Transport, Locked: true, Protected: base64.StdEncoding.EncodeToString(encrypted), Tools: m.Tools, Allowed: m.Allowed}
	return nil
}

func openMCPConnection(r resource) (object, error) {
	encrypted, err := base64.StdEncoding.DecodeString(r.MCP.Protected)
	if err != nil {
		return nil, errors.New("加密的 MCP 配置已损坏")
	}
	raw, err := mcpDPAPI(r.ID, encrypted, false)
	if err != nil {
		return nil, errors.New("当前 Windows 用户无法解密此 MCP 配置，请重新导入")
	}
	defer clear(raw)
	var def object
	if json.Unmarshal(raw, &def) != nil || transportOf(def) != r.MCP.Transport {
		return nil, errors.New("MCP 连接配置无效")
	}
	return def, nil
}
