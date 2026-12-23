package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo"
)

// The project comes from the owning conversation. Markdown supplies only a
// relative name. Use the same bounded, link-safe reader as change snapshots.
func (b *Board) PreviewFile(cwd, name string) (string, error) {
	cwd = filepath.FromSlash(strings.TrimPrefix(filepath.ToSlash(cwd), "//?/"))
	if !filepath.IsAbs(cwd) || strings.HasPrefix(filepath.ToSlash(cwd), "//") ||
		!filepath.IsLocal(name) || projectRelativePath(cwd, name) == "" {
		return "", errors.New("只能预览当前项目内的文件")
	}
	root, err := os.OpenRoot(cwd)
	if err != nil {
		return "", errors.New("项目目录不存在或无法访问")
	}
	defer root.Close()
	v, err := readVersion(root, filepath.Clean(name))
	if err != nil {
		return "", err
	}
	if !v.exists {
		return "", errors.New("文件不存在或已移动")
	}
	return strings.TrimPrefix(string(v.data), "\uFEFF"), nil
}

// Both file-change notifications and model-written paths are untrusted. Only
// pass a regular document in this project to the desktop's default application.
func documentPath(cwd, name string) (string, error) {
	cwd = filepath.FromSlash(strings.TrimPrefix(filepath.ToSlash(cwd), "//?/"))
	if !filepath.IsAbs(cwd) || strings.HasPrefix(filepath.ToSlash(cwd), "//") {
		return "", errors.New("请选择本机项目目录")
	}
	rel := projectRelativePath(cwd, name)
	if rel == "" {
		return "", errors.New("只能打开当前项目内的文档")
	}
	switch strings.ToLower(filepath.Ext(rel)) {
	case ".doc", ".docx", ".xls", ".xlsx", ".pdf":
	default:
		return "", errors.New("仅支持 Word、Excel 和 PDF 文档")
	}
	path := filepath.Clean(cwd)
	parts := strings.Split(rel, "/")
	for i, part := range parts {
		path = filepath.Join(path, part)
		info, err := os.Lstat(path)
		if err != nil {
			return "", errors.New("文件不存在、已移动或无法访问")
		}
		if (i < len(parts)-1 && !info.IsDir()) || (i == len(parts)-1 && !info.Mode().IsRegular()) {
			return "", errors.New("不能打开目录、链接或特殊文件")
		}
	}
	return path, nil
}

// Check only explicit paths in a final reply. Never scan the project or read
// document contents, and recheck the path when the user clicks Open.
func (b *Board) ExistingDocuments(cwd string, names []string) []string {
	found := []string{}
	for _, name := range names {
		if _, err := documentPath(cwd, name); err == nil {
			found = append(found, name)
		}
	}
	return found
}

func (b *Board) OpenDocument(cwd, name string) error {
	path, err := documentPath(cwd, name)
	if err != nil {
		return err
	}
	if err := mygo.Shell.OpenPath(path); err != nil {
		return errors.New("请检查系统是否已设置默认应用")
	}
	return nil
}
