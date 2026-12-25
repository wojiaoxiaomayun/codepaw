package main

import (
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

// The project comes from the owning conversation. Markdown supplies only a
// relative name. Use the same bounded, link-safe reader as change snapshots.
func previewRoot(cwd, name string) (*os.Root, error) {
	cwd = filepath.FromSlash(strings.TrimPrefix(filepath.ToSlash(cwd), "//?/"))
	if !filepath.IsAbs(cwd) || strings.HasPrefix(filepath.ToSlash(cwd), "//") ||
		!filepath.IsLocal(name) || projectRelativePath(cwd, name) == "" {
		return nil, errors.New("只能预览当前项目内的文件")
	}
	root, err := os.OpenRoot(cwd)
	if err != nil {
		return nil, errors.New("项目目录不存在或无法访问")
	}
	return root, nil
}

func (b *Board) PreviewFile(cwd, name string) (string, error) {
	root, err := previewRoot(cwd, name)
	if err != nil {
		return "", err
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

// Return a bounded snapshot, never a general-purpose URL to a path on disk.
// SVG uses the text reader and is displayed only in an image element.
func (b *Board) PreviewImage(cwd, name string) (object, error) {
	media := imageTypes[strings.ToLower(filepath.Ext(name))]
	if media == "" {
		return nil, errors.New("不支持的图片格式")
	}
	root, err := previewRoot(cwd, name)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	v, err := readProjectFile(root, filepath.Clean(name), 12<<20)
	if err != nil {
		return nil, err
	}
	if !v.exists {
		return nil, errors.New("图片不存在或已移动")
	}
	if http.DetectContentType(v.data) != media {
		return nil, errors.New("图片格式与文件扩展名不符")
	}
	return object{"type": media, "data": v.data, "size": len(v.data)}, nil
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
	path := filepath.Clean(cwd)
	parts := strings.Split(rel, "/")
	for i, part := range parts {
		if strings.TrimRight(part, " .") != part {
			return "", errors.New("无效的文件路径")
		}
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
	rules, err := b.fileRules()
	if err != nil {
		return found
	}
	for _, name := range names {
		if _, ok := rules[fileExtension(name)]; !ok {
			continue
		}
		if _, err := documentPath(cwd, name); err == nil {
			found = append(found, name)
		}
	}
	return found
}

// Only construct file URLs from validated local paths. Keep literal spaces,
// percent signs and hashes out of the URL syntax.
func documentURL(path string) string {
	u := url.URL{Scheme: "file", Path: "/" + strings.TrimPrefix(filepath.ToSlash(path), "/")}
	return u.String()
}

func (b *Board) OpenDocument(cwd, name string) error {
	path, err := documentPath(cwd, name)
	if err != nil {
		return err
	}
	rules, err := b.fileRules()
	if err != nil {
		return err
	}
	rule, ok := rules[fileExtension(path)]
	if !ok {
		return errors.New("尚未设置此类型的打开规则")
	}
	return launchDocument(path, rule)
}
