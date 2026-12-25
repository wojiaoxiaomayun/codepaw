package main

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

const taskUpdateDir = ".codepaw-updates"

func canLearn(t taskDefinition, r taskRun) bool {
	if !t.AutoLearn || r.Status != "done" || r.Error != "" || r.ReadOnlyFallback {
		return false
	}
	if t.Access != "workspace" && t.Access != "full" {
		return false
	}
	if rt := r.Runtime; rt != nil && (rt.EffectiveAccess == "read-only" || (rt.Turn != nil && rt.Turn.Access == "read-only")) {
		return false
	}
	// Free-form runs have no level. A warning or incident is still a valid
	// finding, but an explicitly unknown structured result isn't verified.
	return !t.Structured || r.Level != "unknown"
}

// Codex prepares complete replacements inside this run's output. Absence
// always means "keep", never "delete". Validate the whole batch first.
func taskUpdates(t taskDefinition, r taskRun) ([]projectFileChange, error) {
	root, err := os.OpenRoot(r.Workspace)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	stage := filepath.ToSlash(filepath.Join(r.Output, taskUpdateDir))
	info, err := root.Lstat(stage)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil || !info.IsDir() || info.Mode()&fs.ModeSymlink != 0 {
		return nil, errors.New("任务经验暂存目录无效")
	}
	doc, err := readProjectFile(root, "TASK.md", 512<<10)
	if err != nil || !doc.exists || digest(doc.data) != t.Hash {
		return nil, errors.New("任务说明在运行期间发生变化，请核对 TASK.md")
	}
	var changes []projectFileChange
	var size, count int
	err = fs.WalkDir(root.FS(), stage, func(src string, d fs.DirEntry, err error) error {
		if err != nil || src == stage {
			return err
		}
		path := strings.TrimPrefix(src, stage+"/")
		group, _, nested := strings.Cut(path, "/")
		memory := path == "MEMORY.md" && !d.IsDir()
		if !memory && ((group != "references" && group != "scripts") || (!nested && !d.IsDir())) {
			return fmt.Errorf("不支持的任务经验路径 · %s", path)
		}
		if projectRelativePath(r.Workspace, path) != path || d.Type()&fs.ModeSymlink != 0 || strings.EqualFold(d.Name(), "TASK.md") {
			return fmt.Errorf("无效的路径或链接 · %s", path)
		}
		if d.IsDir() {
			return nil
		}
		count++
		if count > 500 {
			return errors.New("单次更新不能超过 500 个文件")
		}
		next, err := readProjectFile(root, src, projectTextLimit)
		if err != nil {
			return fmt.Errorf("%s · %w", path, err)
		}
		if !next.exists || len(bytes.TrimSpace(next.data)) == 0 {
			return fmt.Errorf("不能用空文件覆盖任务经验 · %s", path)
		}
		if memory && (len(next.data) > 128<<10 || !utf8.Valid(next.data) || bytes.IndexByte(next.data, 0) >= 0) {
			return errors.New("MEMORY.md 须为 128 KiB 以内的 UTF-8 文本")
		}
		current, err := readProjectFile(root, path, projectTextLimit)
		if err != nil {
			return fmt.Errorf("%s · %w", path, err)
		}
		if bytes.Equal(current.data, next.data) {
			return nil
		}
		if current.exists {
			info, err := root.Lstat(path)
			if err != nil || info.ModTime().UnixMilli() > r.Start {
				return fmt.Errorf("运行期间文件已变化 · %s", path)
			}
			next.mode = current.mode
		}
		size += len(current.data) + len(next.data)
		if size > undoMemoryLimit {
			return errors.New("更新前后的文件总大小不能超过 64 MiB")
		}
		changes = append(changes, projectFileChange{path, current, next})
		return nil
	})
	return changes, err
}

func publishTaskUpdates(r taskRun, updates []projectFileChange) (func(error) error, error) {
	root, err := os.OpenRoot(r.Workspace)
	if err != nil {
		return nil, err
	}
	for _, u := range updates {
		if err := root.MkdirAll(filepath.Dir(u.path), 0700); err != nil {
			root.Close()
			return nil, err
		}
	}
	finish, err := publishProjectFiles(root, updates)
	if err != nil {
		root.Close()
		return nil, err
	}
	return func(err error) error {
		defer root.Close()
		if err = finish(err); err != nil {
			return err
		}
		// Remove only the copies just published. Leave any later edits or
		// unexpected files intact, and never remove the output directory.
		stage := filepath.Join(r.Output, taskUpdateDir)
		for _, u := range updates {
			src := filepath.Join(stage, u.path)
			staged, err := readProjectFile(root, src, projectTextLimit)
			if err != nil || !bytes.Equal(staged.data, u.replacement.data) || root.Remove(src) != nil {
				continue
			}
			for dir := filepath.Dir(src); dir != stage; dir = filepath.Dir(dir) {
				if root.Remove(dir) != nil {
					break
				}
			}
		}
		_ = root.Remove(stage)
		return nil
	}, nil
}
