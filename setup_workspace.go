package main

import (
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf16"
)

// Setup runs the bundled executable before installation, without starting a
// window or taking the single-instance lock. nsExec reads UTF-16LE from stdout.
func setupWorkspaceCommand(args []string) int {
	file, err := workspaceConfigFile()
	var result string
	if err == nil {
		result, err = setupWorkspace(file, args)
	}
	if err != nil {
		result = err.Error()
	}
	if result != "" {
		// A fixed ASCII prefix makes wide output detectable even for short paths.
		_ = binary.Write(os.Stdout, binary.LittleEndian, utf16.Encode([]rune("CodePaw:"+result)))
	}
	if err != nil {
		return 1
	}
	return 0
}

func setupWorkspace(file string, args []string) (string, error) {
	if len(args) != 0 && (len(args) != 4 || args[0] != "apply" && args[0] != "check") {
		return "", errors.New("安装参数无效")
	}
	// Check before copying program files and recheck under the lease when
	// committing. Leaving the selected location unchanged needs no write.
	if len(args) > 0 && !strings.EqualFold(filepath.Clean(args[1]), filepath.Clean(args[2])) {
		lease, err := workspaceLease(file, true)
		if err != nil {
			return "", err
		}
		defer lease.Close()
	}
	p, err := readWorkspacePaths(file)
	if err != nil {
		return "", err
	}
	current := p.Current
	if p.Pending != "" {
		current = p.Pending
	}
	if len(args) == 0 {
		return current, nil
	}
	original, dest, install := filepath.Clean(args[1]), filepath.Clean(args[2]), filepath.Clean(args[3])
	if !strings.EqualFold(original, current) {
		return "", errors.New("数据目录已更改，请重新运行安装程序")
	}
	if !filepath.IsAbs(dest) || filepath.Dir(dest) == dest || !filepath.IsAbs(install) {
		return "", errors.New("请选择完整的文件夹路径，不能直接使用磁盘根目录")
	}
	if overlappingWorkspaces(install, dest) || overlappingWorkspaces(filepath.Dir(file), dest) {
		return "", errors.New("数据目录不能与程序目录或配置目录相同或互相包含")
	}
	if strings.EqualFold(current, dest) {
		return "", nil
	}
	if p.Pending != "" {
		return "", errors.New("已有待迁移的数据，请先启动 CodePaw 完成迁移")
	}
	db, dbErr := os.Stat(filepath.Join(current, "codepaw.db"))
	if dbErr == nil && !db.Mode().IsRegular() {
		return "", errors.New("原工作区数据库无效，请先检查数据目录")
	}
	if dbErr != nil {
		if !os.IsNotExist(dbErr) {
			return "", dbErr
		}
		// A configured but missing database is not a fresh installation.
		if _, e := os.Stat(file); !os.IsNotExist(e) {
			return "", fmt.Errorf("找不到原工作区数据库，请检查磁盘或恢复原目录 · %s", current)
		}
	}
	if err = checkSetupTarget(current, dest); err != nil || args[0] == "check" {
		return "", err
	}
	if err = os.MkdirAll(dest, 0700); err != nil {
		return "", err
	}
	if err = checkWorkspaceTarget(current, dest); err != nil {
		return "", err
	}
	if dbErr == nil {
		// Use the same checked copy and recovery path as Settings on next start.
		p.Pending, p.Problem = dest, ""
	} else {
		// Configured locations must already contain a valid database on launch.
		s, err := openStore(dest)
		if err != nil {
			return "", err
		}
		if err = s.db.Close(); err != nil {
			return "", err
		}
		p.Current = dest
	}
	return "", p.save(file)
}

// The directory page also accepts a new nested path. Validate its first
// missing component without creating the selected directory on Back/Cancel.
func checkSetupTarget(current, dest string) error {
	candidate := dest
	for {
		parent := filepath.Dir(candidate)
		if _, err := os.Stat(parent); err == nil {
			break
		} else if !os.IsNotExist(err) || parent == candidate {
			return err
		}
		candidate = parent
	}
	if err := checkWorkspaceTarget(current, candidate); err != nil {
		return err
	}
	writable := candidate
	if _, err := os.Stat(candidate); os.IsNotExist(err) {
		writable = filepath.Dir(candidate)
	}
	f, err := os.CreateTemp(writable, ".codepaw-write-*")
	if err != nil {
		return fmt.Errorf("无法写入数据目录 · %w", err)
	}
	return errors.Join(f.Close(), os.Remove(f.Name()))
}
