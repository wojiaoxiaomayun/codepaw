package main

import (
	"context"
	"crypto/sha256"
	"encoding/xml"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
	"unicode/utf8"
)

// Follow the nearest checkout boundary, including .git files in worktrees.
// Checking markers never launches an optional client or contacts a server.
func svnRoot(cwd string) string {
	if !filepath.IsAbs(cwd) {
		return ""
	}
	for dir := filepath.Clean(cwd); ; dir = filepath.Dir(dir) {
		if _, err := os.Lstat(filepath.Join(dir, ".git")); err == nil {
			return ""
		}
		if m, err := os.Lstat(filepath.Join(dir, ".svn")); err == nil && m.IsDir() {
			return dir
		}
		if dir == filepath.Dir(dir) {
			return ""
		}
	}
}

func findSvnPath() (string, error) {
	if path, err := exec.LookPath("svn"); err == nil && filepath.IsAbs(path) {
		return path, nil
	}
	if runtime.GOOS == "windows" {
		for _, key := range []string{"ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"} {
			path := filepath.Join(os.Getenv(key), "TortoiseSVN", "bin", "svn.exe")
			if info, err := os.Stat(path); filepath.IsAbs(path) && err == nil && info.Mode().IsRegular() {
				return path, nil
			}
		}
	}
	return "", errors.New("未找到 svn 命令行工具。请安装 SVN 或在 TortoiseSVN 安装程序中启用 Command line client tools，然后刷新")
}

var errSvnLarge = errors.New("SVN 输出过大，请在本地 SVN 客户端查看")
var errSvnChanged = errors.New("SVN 工作副本已变化，请刷新后重新确认")

func runSvn(ctx context.Context, root, input string, limit int, args ...string) (string, error) {
	path, err := findSvnPath()
	if err != nil {
		return "", err
	}
	cmd := exec.CommandContext(ctx, path, append([]string{"--non-interactive"}, args...)...)
	hideConsole(cmd)
	cmd.Dir = root
	cmd.Stdin = strings.NewReader(input)
	cmd.WaitDelay = 2 * time.Second
	out, diag := &limitedOutput{limit: limit}, &limitedOutput{limit: 4096}
	cmd.Stdout, cmd.Stderr = out, diag
	err = cmd.Run()
	if ctx.Err() != nil {
		return "", errors.New("SVN 操作已取消或超时，请刷新并核对工作副本状态")
	}
	if err != nil {
		detail := strings.TrimSpace(gitURLUser.ReplaceAllString(diag.String(), "://"))
		switch {
		case strings.Contains(detail, "E155011"), strings.Contains(detail, "E160028"):
			return "", errors.New("服务器上有更新，请先更新工作副本并核对变更后再提交")
		case strings.Contains(detail, "E170001"), strings.Contains(detail, "E215004"), strings.Contains(detail, "E230001"):
			return "", errors.New("SVN 认证或证书验证失败，请先在本机 SVN 客户端完成认证后重试")
		case detail == "":
			detail = err.Error()
		}
		return "", fmt.Errorf("SVN %s 失败 · %s", args[0], strings.ToValidUTF8(detail, "�"))
	}
	if out.truncated {
		return "", errSvnLarge
	}
	return out.String(), nil
}

// A trailing @ suppresses peg revision parsing. Prefixing ./ also disambiguates
// names beginning with ^/ (repository-relative URLs) and options.
func svnTarget(path string) string {
	if path == "." {
		return "."
	}
	if strings.Contains(path, "@") {
		path += "@"
	}
	return "./" + path
}

type svnChange struct {
	Dir     bool `json:"dir,omitempty"`
	Missing bool `json:"missing,omitempty"`
	Props   bool `json:"props,omitempty"`
}

type svnStatusEntry struct {
	Path  string `xml:"path,attr"`
	State struct {
		Item     string `xml:"item,attr"`
		Props    string `xml:"props,attr"`
		Revision string `xml:"revision,attr"`
		Tree     bool   `xml:"tree-conflicted,attr"`
		Copied   bool   `xml:"copied,attr"`
		MovedTo  string `xml:"moved-to,attr"`
		External bool   `xml:"file-external,attr"`
	} `xml:"wc-status"`
}

type svnInfo struct {
	Kind      string `xml:"kind,attr"`
	Path      string `xml:"path,attr"`
	Root      string `xml:"wc-info>wcroot-abspath"`
	Revision  string `xml:"revision,attr"`
	URL       string `xml:"url"`
	UUID      string `xml:"repository>uuid"`
	Conflicts []struct {
		Base     string `xml:"prev-base-file"`
		Mine     string `xml:"prev-wc-file"`
		Incoming string `xml:"cur-base-file"`
		Prop     string `xml:"prop-file"`
	} `xml:"conflict"`
}

func svnInfoFor(ctx context.Context, root string, paths []string) (map[string]svnInfo, error) {
	result := make(map[string]svnInfo)
	// Bound each Windows command line even on large sets of deletions.
	for len(paths) > 0 {
		args := []string{"info", "--xml", "--depth", "empty", "--"}
		for size := 0; len(paths) > 0 && size < 20000; paths = paths[1:] {
			args = append(args, svnTarget(paths[0]))
			size += len(paths[0]) + 8
		}
		raw, err := runSvn(ctx, root, "", 16<<20, args...)
		if err != nil {
			return nil, err
		}
		var data struct {
			Entries []svnInfo `xml:"entry"`
		}
		if err = xml.Unmarshal([]byte(raw), &data); err != nil {
			return nil, err
		}
		for _, e := range data.Entries {
			result[filepath.ToSlash(e.Path)] = e
		}
	}
	return result, nil
}

func svnStatus(ctx context.Context, root string, pending bool) (gitStatus, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	s := gitStatus{Root: root, SVN: true, Files: []gitFile{}}
	raw, err := runSvn(ctx, root, "", 16<<20, "status", "--xml", "--ignore-externals")
	if err != nil {
		return s, err
	}
	var status struct {
		Entries []svnStatusEntry `xml:"target>entry"`
		Lists   []svnStatusEntry `xml:"changelist>entry"`
	}
	if err = xml.Unmarshal([]byte(raw), &status); err != nil {
		return s, err
	}
	entries := append(status.Entries, status.Lists...)
	paths := []string{"."}
	for i := range entries {
		e := &entries[i]
		e.Path = filepath.ToSlash(e.Path)
		if e.Path != "." && (!filepath.IsLocal(e.Path) || filepath.ToSlash(filepath.Clean(e.Path)) != e.Path || strings.ContainsAny(e.Path, "\r\n:") || strings.Contains("/"+strings.ToLower(e.Path)+"/", "/.svn/")) {
			return s, errors.New("无效的 SVN 变更路径")
		}
		if e.Path != "." && (e.State.Item == "conflicted" || e.State.Props == "conflicted" || (!pending && (e.State.Item == "missing" || e.State.Item == "deleted"))) {
			paths = append(paths, e.Path)
		}
	}
	info, err := svnInfoFor(ctx, root, paths)
	if err != nil {
		return s, err
	}
	base := info["."]
	if base.Root == "" || !strings.EqualFold(filepath.Clean(base.Root), root) {
		return s, errors.New("无法确认 SVN 工作副本根目录")
	}
	s.Branch = "SVN r" + base.Revision
	// Conflict side files are reported as unversioned. Only hide the exact
	// artifacts named by SVN, never a user's similarly named file.
	artifacts := map[string]bool{}
	for _, e := range info {
		for _, c := range e.Conflicts {
			for _, name := range []string{c.Mine, c.Base, c.Incoming, c.Prop} {
				if name != "" {
					artifacts[filepath.Clean(name)] = true
				}
			}
		}
	}
	h := sha256.New()
	fmt.Fprintf(h, "%q %q %q %q\n", root, base.URL, base.UUID, base.Revision)
	var props []string
	for _, e := range entries {
		w := e.State
		if w.Item == "external" || w.External || w.Item == "ignored" || (w.Item == "unversioned" && artifacts[filepath.Join(root, e.Path)]) {
			continue
		}
		f := gitFile{Path: e.Path, SVN: &svnChange{Props: w.Props == "modified"}}
		switch {
		case w.Tree || w.Props == "conflicted":
			f.Kind = "U"
			f.Blocked = "目录结构或属性冲突，请在外部 SVN 客户端解决后刷新"
		case w.Item == "conflicted":
			f.Kind = "U"
		case w.Item == "modified":
			f.Kind = "M"
		case w.Item == "normal" && f.SVN.Props:
			f.Kind = "P"
		case w.Item == "normal" || w.Item == "none":
			continue
		case w.Item == "added":
			f.Kind = "A"
		case w.Item == "deleted" || w.Item == "missing":
			f.Kind = "D"
			f.SVN.Missing = w.Item == "missing"
		case w.Item == "unversioned":
			f.Kind = "?"
		default:
			f.Kind = "T"
			f.Blocked = "此项需要在外部 SVN 客户端处理"
		}
		if pending {
			s.Files = append(s.Files, f)
			continue
		}
		// XML attribute order varies between invocations. Hash parsed values
		// and local file metadata instead of hashing command output.
		fmt.Fprintf(h, "%q %+v\n", e.Path, w)
		item, statErr := os.Lstat(filepath.Join(root, e.Path))
		if f.Kind == "D" {
			f.SVN.Dir = info[e.Path].Kind == "dir"
			if info[e.Path].Kind != "file" || !os.IsNotExist(statErr) {
				f.Blocked = "目录删除或路径被占用，请在外部 SVN 客户端处理"
			}
		} else if statErr != nil || (!item.IsDir() && !item.Mode().IsRegular()) {
			if f.Blocked == "" {
				f.Blocked = "链接或特殊文件，请在外部 SVN 客户端处理"
			}
		} else {
			f.SVN.Dir = item.IsDir()
			if !item.IsDir() {
				fmt.Fprintf(h, "%v %d %d\n", item.Mode(), item.Size(), item.ModTime().UnixNano())
			}
			if f.Kind == "?" && item.IsDir() {
				if _, err := os.Stat(filepath.Join(root, e.Path, ".svn")); err == nil {
					f.Blocked = "请在嵌套的工作副本中处理"
				}
				if _, err := os.Stat(filepath.Join(root, e.Path, ".git")); err == nil {
					f.Blocked = "请在嵌套的 Git 仓库中处理"
				}
			}
		}
		if f.Kind != "U" && (w.MovedTo != "" || w.Copied) {
			f.Blocked = "复制或移动请在外部 SVN 客户端成对处理"
		}
		if f.SVN.Props && f.Blocked == "" {
			props = append(props, e.Path)
		}
		f.Discardable = f.Blocked == "" && (f.Kind == "M" || f.Kind == "D" || f.Kind == "P" || f.Kind == "A")
		s.Files = append(s.Files, f)
	}
	if len(props) > 0 {
		for len(props) > 0 {
			n := 0
			for size := 0; n < len(props) && size < 20000; n++ {
				size += len(props[n]) + 8
			}
			diff, err := svnPropertyDiff(ctx, root, props[:n], 8<<20)
			if err != nil {
				return s, err
			}
			h.Write([]byte(diff))
			props = props[n:]
		}
	}
	s.Version = fmt.Sprintf("svn-%x", h.Sum(nil))
	return s, nil
}

func checkedSvnStatus(ctx context.Context, root, version string) (gitStatus, error) {
	if root == "" || svnRoot(root) != root {
		return gitStatus{}, errSvnChanged
	}
	s, err := svnStatus(ctx, root, false)
	if err == nil && s.Version != version {
		return gitStatus{}, errSvnChanged
	}
	return s, err
}

func svnPropertyDiff(ctx context.Context, root string, paths []string, limit int) (string, error) {
	args := []string{"diff", "--internal-diff", "--properties-only", "--depth", "empty", "--"}
	for _, p := range paths {
		args = append(args, svnTarget(p))
	}
	return runSvn(ctx, root, "", limit, args...)
}

func svnFilePatch(ctx context.Context, root string, f gitFile, limit int) (gitPatch, error) {
	if f.Blocked != "" {
		return gitPatch{Note: f.Blocked}, nil
	}
	if f.SVN.Dir && !f.SVN.Props {
		if f.Kind == "?" {
			return gitPatch{Note: "先添加目录，再逐个勾选其中需要提交的文件。"}, nil
		}
		return gitPatch{Note: "新增目录。提交时只包含勾选的内容。"}, nil
	}
	var text string
	var err error
	switch {
	case f.Kind == "?" || f.SVN.Missing:
		if f.SVN.Missing {
			text, err = runSvn(ctx, root, "", limit, "cat", "-r", "BASE", "--", svnTarget(f.Path))
		} else {
			dir, openErr := os.OpenRoot(root)
			if openErr != nil {
				return gitPatch{}, openErr
			}
			defer dir.Close()
			file, e := readProjectFile(dir, f.Path, int64(limit))
			if e != nil {
				return gitPatch{Note: "无法预览此文件，可能过大或已变化"}, nil
			}
			text = string(file.data)
		}
		if text != "" && err == nil {
			lines := strings.Split(strings.TrimSuffix(text, "\n"), "\n")
			if f.SVN.Missing {
				text = fmt.Sprintf("@@ -1,%d +0,0 @@\n-", len(lines)) + strings.Join(lines, "\n-")
			} else {
				text = fmt.Sprintf("@@ -0,0 +1,%d @@\n+", len(lines)) + strings.Join(lines, "\n+")
			}
		}
	case f.Kind == "P" || f.SVN.Dir:
		text, err = svnPropertyDiff(ctx, root, []string{f.Path}, limit)
	default:
		text, err = runSvn(ctx, root, "", limit, "diff", "--internal-diff", "--ignore-properties", "--depth", "empty", "--", svnTarget(f.Path))
	}
	if errors.Is(err, errSvnLarge) || len(text) > limit || strings.Count(text, "\n") > 15000 {
		return gitPatch{Note: "差异过大，已省略内容"}, nil
	}
	if err != nil {
		return gitPatch{}, err
	}
	if !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
		return gitPatch{Note: "二进制或非 UTF-8 文件，无法显示文本差异"}, nil
	}
	return gitPatch{Text: text}, nil
}

func (b *Board) SvnDiff(ctx context.Context, root, version, path string) (gitPatch, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	s, err := checkedSvnStatus(ctx, root, version)
	if err != nil {
		return gitPatch{}, err
	}
	f, err := s.find(path, false)
	if err != nil {
		return gitPatch{}, err
	}
	patch, err := svnFilePatch(ctx, root, f, 1<<20)
	if err == nil && f.Blocked == "" && f.SVN.Props && f.Kind != "P" && !f.SVN.Dir {
		patch.Properties, err = svnPropertyDiff(ctx, root, []string{f.Path}, 1<<20)
	}
	return patch, err
}
