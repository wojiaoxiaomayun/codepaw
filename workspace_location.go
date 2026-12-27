package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

// Keep the pointer outside the database it locates. A missing configured
// drive must never silently create a second, empty workspace.
type workspacePaths struct {
	Current  string `json:"current"`
	Pending  string `json:"pending,omitempty"`
	Previous string `json:"previous,omitempty"`
	Problem  string `json:"problem,omitempty"`
}

func workspaceConfigFile() (string, error) {
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "workspace-location.json"), nil
}

func readWorkspacePaths(file string) (workspacePaths, error) {
	var paths workspacePaths
	data, err := os.ReadFile(file)
	if os.IsNotExist(err) {
		paths.Current, err = mygo.App.Path(mygo.PathCache)
		return paths, err
	}
	if err != nil {
		return paths, err
	}
	if json.Unmarshal(data, &paths) != nil || !filepath.IsAbs(paths.Current) || paths.Pending != "" && !filepath.IsAbs(paths.Pending) {
		return paths, fmt.Errorf("工作目录配置无效，请检查 %s", file)
	}
	return paths, nil
}
func (p workspacePaths) save(file string) error {
	data, err := json.Marshal(p)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(file), ".workspace-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	err = errors.Join(err, f.Sync(), f.Close())
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), file)
}

// Every process (including --new-window) holds a shared lease for the entire
// store lifetime. Only startup may take the exclusive lease to switch roots.
func workspaceLease(file string, exclusive bool) (*os.File, error) {
	f, err := os.OpenFile(file+".lock", os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	deadline := time.Now().Add(2 * time.Second)
	for {
		if err = lockWorkspaceFile(f, exclusive); err == nil {
			return f, nil
		}
		if time.Now().After(deadline) {
			f.Close()
			return nil, fmt.Errorf("工作目录被占用，请关闭其他 CodePaw 窗口后重试 · %w", err)
		}
		time.Sleep(80 * time.Millisecond)
	}
}

func openConfiguredStore(file string) (*workspaceStore, error) {
	moving := false
	for {
		lease, err := workspaceLease(file, false)
		if err != nil {
			return nil, err
		}
		paths, err := readWorkspacePaths(file)
		if err != nil {
			lease.Close()
			return nil, err
		}
		if paths.Pending != "" {
			lease.Close()
			if err = applyWorkspaceMove(file); err != nil {
				return nil, err
			}
			moving = true
			continue
		}
		if _, err = os.Stat(file); err == nil {
			if fi, e := os.Stat(filepath.Join(paths.Current, "codepaw.db")); e != nil || !fi.Mode().IsRegular() {
				lease.Close()
				return nil, fmt.Errorf("找不到工作目录中的 codepaw.db，请检查磁盘或恢复原目录后重试 · %s", paths.Current)
			}
		}
		s, err := openStore(paths.Current)
		if err != nil {
			lease.Close()
			return nil, err
		}
		s.locationFile, s.lease = file, lease
		if moving {
			s.moveNotice = paths.Problem
			if s.moveNotice == "" {
				s.moveNotice = "工作目录已迁移至 " + paths.Current + "，原目录已保留"
			}
		}
		return s, nil
	}
}

func applyWorkspaceMove(file string) error {
	lease, err := workspaceLease(file, true)
	if err != nil {
		return err
	}
	defer lease.Close()
	p, err := readWorkspacePaths(file)
	if err != nil || p.Pending == "" {
		return err
	}
	if err = migrateWorkspace(p.Current, p.Pending); err != nil {
		p.Problem = "迁移失败，仍使用原工作目录 · " + err.Error()
	} else {
		p.Previous, p.Current = p.Current, p.Pending
		p.Problem = ""
	}
	p.Pending = ""
	return p.save(file)
}

func (b *Board) WorkspaceDirectory() (workspacePaths, error) {
	s, err := b.library()
	if err != nil {
		return workspacePaths{}, err
	}
	return readWorkspacePaths(s.locationFile)
}

func (b *Board) PickWorkspaceDirectory(ctx context.Context) (string, error) {
	s, err := b.library()
	if err != nil {
		return "", err
	}
	dir, err := pickSkillFolder(ctx, "选择空文件夹，或选择磁盘以新建 CodePaw 目录")
	if err != nil || dir == "" {
		return "", err
	}
	dest, err := workspaceDestination(s.dir, dir)
	if err != nil {
		return "", err
	}
	s.moveMu.Lock()
	s.picked = dest
	s.moveMu.Unlock()
	return dest, nil
}

// Only a directory returned by this process's picker may become a new root.
// Cancelling a restart leaves the plan visible and reversible until next launch.
func (b *Board) SetWorkspaceDirectory(dest string) (workspacePaths, error) {
	s, err := b.library()
	if err != nil {
		return workspacePaths{}, err
	}
	s.moveMu.Lock()
	defer s.moveMu.Unlock()
	p, err := readWorkspacePaths(s.locationFile)
	if err != nil {
		return p, err
	}
	if !strings.EqualFold(p.Current, s.dir) {
		return p, errConflict
	}
	if dest != "" {
		if s.picked != dest || p.Pending != "" {
			return p, errors.New("请重新选择工作目录")
		}
		if err = checkWorkspaceTarget(s.dir, dest); err != nil {
			return p, err
		}
	}
	p.Pending = dest
	p.Problem = ""
	if err = p.save(s.locationFile); err != nil {
		return p, err
	}
	s.picked = ""
	return p, nil
}

func (b *Board) RestartForWorkspace() error {
	paths, err := b.WorkspaceDirectory()
	if err != nil {
		return err
	}
	if paths.Pending == "" {
		return errors.New("请先选择新工作目录")
	}
	if b.moving.CompareAndSwap(false, true) {
		mygo.App.Relaunch()
	}
	return nil
}
