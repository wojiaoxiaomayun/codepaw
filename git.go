package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type gitFile struct {
	SVN          *svnChange `json:"svn,omitempty"`
	Path         string     `json:"path"`
	From         string     `json:"from,omitempty"`
	Kind         string     `json:"kind"`
	Staged       bool       `json:"staged"`
	Discardable  bool       `json:"discardable,omitempty"`
	Blocked      string     `json:"blocked,omitempty"`
	ours, theirs string
}

type gitStatus struct {
	Roots     *repositoryRoots `json:"roots,omitempty"`
	SVN       bool             `json:"svn,omitempty"`
	Root      string           `json:"root"`
	Branch    string           `json:"branch"`
	Version   string           `json:"version"`
	Files     []gitFile        `json:"files"`
	Upstream  string           `json:"upstream,omitempty"`
	Ahead     int              `json:"ahead"`
	Behind    int              `json:"behind"`
	Operation string           `json:"operation,omitempty"`
	head      string
}

type gitPatch struct {
	Properties string `json:"properties,omitempty"`
	Text       string `json:"text"`
	Note       string `json:"note"`
}

// Bound captured output even for generated files with very long lines.
type limitedOutput struct {
	strings.Builder
	limit     int
	truncated bool
}

func (o *limitedOutput) Write(p []byte) (int, error) {
	n := len(p)
	if o.Len()+n > o.limit {
		o.truncated = true
		p = p[:o.limit-o.Len()]
	}
	_, err := o.Builder.Write(p)
	return n, err
}

// A single branch lookup runs several Git commands. Avoid walking the
// Windows PATH and probing every PATHEXT suffix again for each command.
var gitPath = sync.OnceValues(findGitPath)

func findGitPath() (string, error) {
	if path, err := exec.LookPath("git"); err == nil {
		return path, nil
	}
	if runtime.GOOS == "windows" {
		for _, dir := range []string{os.Getenv("ProgramFiles"), filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs")} {
			path := filepath.Join(dir, "Git", "cmd", "git.exe")
			if st, err := os.Stat(path); filepath.IsAbs(path) && err == nil && !st.IsDir() {
				return path, nil
			}
		}
	}
	return "", errors.New("找不到 Git，请安装 Git 并重新打开面板")
}

var errGitLarge = errors.New("Git 输出过大，请使用本地 Git 查看")
var errNotGitRepo = errors.New("这个项目不是 Git 仓库")
var gitURLUser = regexp.MustCompile(`(://)[^/\s]+@`)

func runGit(ctx context.Context, dir, input string, limit int, args ...string) (string, error) {
	path, err := gitPath()
	if err != nil {
		return "", err
	}
	base := []string{"--no-pager", "--literal-pathspecs", "-c", "core.quotepath=false", "-c", "core.fsmonitor=false", "-c", "color.ui=false"}
	cmd := exec.CommandContext(ctx, path, append(base, args...)...)
	hideConsole(cmd)
	cmd.Dir = dir
	for _, entry := range os.Environ() {
		key, _, _ := strings.Cut(entry, "=")
		switch strings.ToUpper(key) {
		case "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE", "GIT_PREFIX":
			continue
		}
		cmd.Env = append(cmd.Env, entry)
	}
	cmd.Env = append(cmd.Env, "LC_ALL=C", "GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0", "GIT_MERGE_AUTOEDIT=no")
	if args[0] == "fetch" || args[0] == "push" {
		cmd.Env = append(cmd.Env, "GCM_INTERACTIVE=never", "GIT_ASKPASS=", "SSH_ASKPASS_REQUIRE=never")
	}
	cmd.Stdin = strings.NewReader(input)
	out, diag := &limitedOutput{limit: limit}, &limitedOutput{limit: 4096}
	cmd.Stdout, cmd.Stderr = out, diag
	cmd.WaitDelay = 2 * time.Second
	err = cmd.Run()
	if ctx.Err() != nil {
		return "", errors.New("Git 操作已取消或超时，请刷新后重试")
	}
	// diff --no-index returns 1 when there are differences.
	noIndex := len(args) > 1 && args[0] == "diff" && args[1] == "--no-index"
	if err != nil && !(noIndex && cmd.ProcessState != nil && cmd.ProcessState.ExitCode() == 1) {
		detail := strings.TrimSpace(diag.String())
		detail = gitURLUser.ReplaceAllString(detail, "://")
		if strings.Contains(detail, "would be overwritten by merge") {
			detail = "远程更新会覆盖本地文件。请先保存这些修改再同步。\n" + detail
		}
		if strings.Contains(detail, "not a git repository") {
			return "", errNotGitRepo
		}
		if detail == "" {
			detail = err.Error()
		}
		return "", fmt.Errorf("Git %s 失败 · %s", args[0], detail)
	}
	if out.truncated {
		return "", errGitLarge
	}
	return out.String(), nil
}

// Porcelain v2 -z keeps path spaces, non-ASCII names and both sides of renames.
// The index object IDs also let us detect changes between confirmation and commit.
func parseGitStatus(root, raw string) (gitStatus, error) {
	s := gitStatus{Root: root, Files: []gitFile{}}
	version := sha256.New()
	bad := errors.New("无法解析 Git 状态，请刷新或检查文件名编码")
	for raw != "" {
		var line string
		line, raw, _ = strings.Cut(raw, "\x00")
		// An SVN working copy may share this root or live below it. Its
		// untracked database must never be offered for staging in Git.
		if strings.HasPrefix(line, "? ") && strings.Contains("/"+strings.ToLower(line[2:])+"/", "/.svn/") {
			continue
		}
		// A background fetch can change these counts without changing the user's selection.
		if strings.HasPrefix(line, "# branch.ab ") {
			fmt.Sscanf(line, "# branch.ab +%d -%d", &s.Ahead, &s.Behind)
			continue
		}
		fmt.Fprintf(version, "%s\x00", line)
		if strings.HasPrefix(line, "# branch.upstream ") {
			s.Upstream = strings.TrimPrefix(line, "# branch.upstream ")
			continue
		}
		if strings.HasPrefix(line, "# branch.head ") {
			s.Branch = strings.TrimPrefix(line, "# branch.head ")
			continue
		}
		if strings.HasPrefix(line, "# branch.oid ") {
			s.head = strings.TrimPrefix(line, "# branch.oid ")
			continue
		}
		if len(line) < 3 || line[0] == '#' {
			continue
		}
		var path, from, xy, sub, indexMode, ours, theirs string
		switch line[0] {
		case '?':
			path, xy = line[2:], ".?"
		case '1', '2', 'u':
			n := 9
			if line[0] == '2' {
				n = 10
			}
			if line[0] == 'u' {
				n = 11
			}
			parts := strings.SplitN(line, " ", n)
			if len(parts) != n {
				return s, bad
			}
			path, xy, sub, indexMode = parts[n-1], parts[1], parts[2], parts[4]
			if line[0] == '2' {
				from, raw, _ = strings.Cut(raw, "\x00")
				fmt.Fprintf(version, "%s\x00", from)
				if from == "" {
					return s, bad
				}
			}
			if line[0] == 'u' {
				xy = ".U"
				ours, theirs = parts[4], parts[5]
			}
		default:
			continue
		}
		if len(xy) != 2 || !utf8.ValidString(path) || !utf8.ValidString(from) || !filepath.IsLocal(path) || (from != "" && !filepath.IsLocal(from)) {
			return s, bad
		}
		for i := 0; i < 2; i++ {
			if xy[i] == '.' {
				continue
			}
			f := gitFile{Path: path, Staged: i == 0, Kind: xy[i : i+1]}
			if f.Kind == "U" {
				f.Blocked = "点击查看并解决冲突"
				f.ours, f.theirs = ours, theirs
			} else if strings.HasSuffix(path, "/") || (!f.Staged && f.Kind == "M" && strings.HasPrefix(sub, "S.")) {
				f.Blocked = "请在嵌套仓库中处理更改"
			}
			f.Discardable = !f.Staged && f.Blocked == "" && (f.Kind == "M" || f.Kind == "D") &&
				(indexMode == "100644" || indexMode == "100755")
			if xy[i] == 'R' || xy[i] == 'C' {
				f.From = from
			}
			s.Files = append(s.Files, f)
		}
	}
	s.Version = fmt.Sprintf("%x", version.Sum(nil))
	if s.Branch == "(detached)" {
		s.Branch = "HEAD · " + s.head[:min(len(s.head), 8)]
	}
	if s.Branch == "" {
		s.Branch = "HEAD"
	}
	return s, nil
}

type gitPending struct {
	SVN       bool   `json:"svn,omitempty"`
	Branch    string `json:"branch"`
	Total     int    `json:"total"`
	Unstaged  int    `json:"unstaged"`
	Staged    int    `json:"staged"`
	Conflicts int    `json:"conflicts"`
}

func pendingCounts(files []gitFile) gitPending {
	var counts gitPending
	paths := make(map[string]struct{}, len(files))
	for _, file := range files {
		paths[file.Path] = struct{}{}
		switch {
		case file.Kind == "U":
			counts.Conflicts++
		case file.Staged:
			counts.Staged++
		default:
			counts.Unstaged++
		}
	}
	counts.Total = len(paths)
	return counts
}

// A tiled workspace can show several projects at once. Keep background
// reads bounded and skip branch history, remote state and patch contents.
var gitPendingSlots = make(chan struct{}, 2)

func (b *Board) GitPending(ctx context.Context, cwd string) (gitPending, error) {
	if !filepath.IsAbs(cwd) {
		return gitPending{}, errNotGitRepo
	}
	select {
	case gitPendingSlots <- struct{}{}:
		defer func() { <-gitPendingSlots }()
	case <-ctx.Done():
		return gitPending{}, ctx.Err()
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	if root := svnRoot(cwd); root != "" {
		s, err := svnStatus(ctx, root, true)
		if err != nil {
			return gitPending{}, err
		}
		counts := pendingCounts(s.Files)
		counts.SVN, counts.Branch = true, s.Branch
		return counts, nil
	}
	raw, err := runGit(ctx, cwd, "", 8<<20, "status", "--porcelain=v2", "--branch", "--no-ahead-behind", "-z", "--untracked-files=all", "--renames")
	if err != nil {
		return gitPending{}, err
	}
	s, err := parseGitStatus(cwd, raw)
	if err != nil {
		return gitPending{}, err
	}
	counts := pendingCounts(s.Files)
	counts.Branch = s.Branch
	return counts, nil
}

// The existing status RPC serves both views. Keep Git-only operations on
// their own status reader so they can never consume an SVN selection.
func (b *Board) GitStatus(ctx context.Context, cwd string) (gitStatus, error) {
	return b.RepositoryStatus(ctx, cwd, "")
}

func (b *Board) gitStatus(ctx context.Context, cwd string) (gitStatus, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if f, err := os.Stat(cwd); !filepath.IsAbs(cwd) || err != nil || !f.IsDir() {
		return gitStatus{}, errors.New("项目目录不存在或无法访问，请重新选择")
	}
	out, err := runGit(ctx, cwd, "", 32768, "rev-parse", "--show-toplevel", "--absolute-git-dir")
	if err != nil {
		return gitStatus{}, err
	}
	top, gitDir, _ := strings.Cut(strings.TrimRight(out, "\r\n"), "\n")
	root := filepath.Clean(filepath.FromSlash(strings.TrimSuffix(top, "\r")))
	if !filepath.IsAbs(root) || !filepath.IsAbs(gitDir) {
		return gitStatus{}, errors.New("无法定位 Git 工作区")
	}
	raw, err := runGit(ctx, root, "", 8<<20, "status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--ahead-behind", "--renames")
	if err != nil {
		return gitStatus{}, err
	}
	s, err := parseGitStatus(root, raw)
	if err != nil {
		return s, err
	}
	// Use the per-worktree Git directory, including in linked worktrees.
	for _, op := range []string{"rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer", "MERGE_HEAD"} {
		info, err := os.Lstat(filepath.Join(gitDir, op))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return s, err
		}
		s.Operation = op
		s.Version = fmt.Sprintf("%x", sha256.Sum256([]byte(s.Version+op+info.ModTime().String())))
		break
	}
	return s, nil
}

func (s gitStatus) find(path string, staged bool) (gitFile, error) {
	for _, f := range s.Files {
		if f.Path == path && f.Staged == staged {
			return f, nil
		}
	}
	return gitFile{}, errors.New("文件状态已变更，请刷新后重试")
}

func (f gitFile) paths() []string {
	if f.From != "" && f.Kind == "R" {
		return []string{f.From, f.Path}
	}
	return []string{f.Path}
}

func gitFilePatch(ctx context.Context, root string, f gitFile, limit int) (gitPatch, error) {
	args := []string{"diff"}
	if f.Kind == "?" {
		// Do not traverse a newly created link, directory or nested repository.
		path := filepath.Join(root, f.Path)
		info, err := os.Lstat(path)
		if err != nil {
			return gitPatch{}, err
		}
		if !info.Mode().IsRegular() {
			return gitPatch{Note: "目录、链接或特殊文件，无法显示文本差异"}, nil
		}
		if info.Size() > int64(limit) {
			return gitPatch{Note: "文件过大，已省略内容"}, nil
		}
		args = append(args, "--no-index")
	} else if f.Staged {
		args = append(args, "--cached")
	}
	args = append(args, "--no-ext-diff", "--no-textconv", "--no-color", "--unified=6", "--no-relative", "--")
	if f.Kind == "?" {
		args = append(args, "/dev/null", f.Path)
	} else {
		args = append(args, f.paths()...)
	}
	text, err := runGit(ctx, root, "", limit, args...)
	if errors.Is(err, errGitLarge) || strings.Count(text, "\n") > 15000 {
		return gitPatch{Note: "差异过大，已省略内容"}, nil
	}
	if err != nil {
		return gitPatch{}, err
	}
	if !utf8.ValidString(text) || strings.Contains(text, "\x00") {
		return gitPatch{Note: "非 UTF-8 文件，无法显示文本差异"}, nil
	}
	if strings.Contains(text, "\nBinary files ") {
		return gitPatch{Note: "二进制文件，无法显示文本差异"}, nil
	}
	return gitPatch{Text: text}, nil
}

func (b *Board) GitDiff(ctx context.Context, cwd, path string, staged bool) (gitPatch, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	s, err := b.gitStatus(ctx, cwd)
	if err != nil {
		return gitPatch{}, err
	}
	f, err := s.find(path, staged)
	if err != nil {
		return gitPatch{}, err
	}
	return gitFilePatch(ctx, s.Root, f, 1<<20)
}

func (b *Board) checkedGitStatus(ctx context.Context, cwd, version string) (gitStatus, error) {
	s, err := b.gitStatus(ctx, cwd)
	if err == nil && s.Version != version {
		return gitStatus{}, errors.New("分支或变更已更新，请刷新后重新确认")
	}
	return s, err
}

func (b *Board) GitStageAll(ctx context.Context, cwd, version string) error {
	return b.updateGitIndex(ctx, cwd, version, true)
}

func (b *Board) GitUnstageAll(ctx context.Context, cwd, version string) error {
	return b.updateGitIndex(ctx, cwd, version, false)
}

func (b *Board) updateGitIndex(ctx context.Context, cwd, version string, stage bool) error {
	if !b.gitWrite.TryLock() {
		return errGitBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return err
	}
	// Pass only listed paths. A path-limited reset leaves worktree files and conflicts alone.
	var paths strings.Builder
	for _, f := range s.Files {
		if f.Staged == stage || f.Blocked != "" {
			continue
		}
		for _, name := range f.paths() {
			paths.WriteString(name)
			paths.WriteByte(0)
		}
	}
	if paths.Len() == 0 {
		if !stage {
			return errors.New("没有已暂存的更改")
		}
		return errors.New("没有可暂存的更改")
	}
	args := []string{"add", "--all"}
	if !stage {
		args = []string{"reset", "-q"}
	}
	args = append(args, "--pathspec-from-file=-", "--pathspec-file-nul")
	_, err = runGit(ctx, s.Root, paths.String(), 65536, args...)
	return err
}

func (b *Board) GitStage(ctx context.Context, cwd, path string, stage bool, version string) error {
	if !b.gitWrite.TryLock() {
		return errGitBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return err
	}
	f, err := s.find(path, !stage)
	if err != nil {
		return err
	}
	if f.Blocked != "" {
		return errors.New(f.Blocked)
	}
	args := []string{"add", "--"}
	if !stage {
		args = []string{"reset", "-q", "--"}
	}
	_, err = runGit(ctx, s.Root, "", 65536, append(args, f.paths()...)...)
	return err
}

func (b *Board) GitCommit(ctx context.Context, cwd, version, message string) (string, error) {
	if !b.gitWrite.TryLock() {
		return "", errGitBusy
	}
	defer b.gitWrite.Unlock()
	return b.commitGit(ctx, cwd, version, message)
}

func (b *Board) commitGit(ctx context.Context, cwd, version, message string) (string, error) {
	message = strings.TrimSpace(message)
	if message == "" || strings.ContainsRune(message, 0) || len(message) > 64<<10 {
		return "", errors.New("请输入有效的提交说明")
	}
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	s, err := b.checkedGitStatus(ctx, cwd, version)
	if err != nil {
		return "", err
	}
	staged := false
	for _, f := range s.Files {
		if f.Kind == "U" {
			return "", errors.New("请先解决文件冲突")
		}
		staged = staged || f.Staged
	}
	if !staged {
		return "", errors.New("尚未暂存任何文件")
	}
	if s.Operation != "" {
		return "", errGitOperation
	}
	_, err = runGit(ctx, s.Root, message+"\n", 1<<20, "commit", "-q", "-F", "-")
	if err != nil {
		return "", err
	}
	hash, _ := runGit(ctx, s.Root, "", 256, "rev-parse", "--short", "HEAD")
	return strings.TrimSpace(hash), nil
}
