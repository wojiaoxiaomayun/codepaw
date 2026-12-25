package main

import (
	"context"
	"encoding/xml"
	"errors"
	"net/url"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type historyRange struct {
	Provider string `json:"provider"`
	From     string `json:"from"`
	To       string `json:"to"`
}

type historyChanges struct {
	Base  string    `json:"base"`
	Files []gitFile `json:"files"`
}

var errRevision = errors.New("无效的历史版本，请刷新后重新选择")

// Only full Git object IDs or numeric SVN revisions cross the bridge. Never
// interpret arbitrary revision expressions, remote URLs or options.
func (r *historyRange) resolve(ctx context.Context, root string, svn bool) error {
	if r.To == "WORKTREE" && r.From == "" {
		return errRevision
	}
	if svn {
		for _, v := range []string{r.From, r.To} {
			if v == "" || v == "WORKTREE" {
				continue
			}
			n, err := strconv.ParseUint(v, 10, 63)
			if err != nil || strconv.FormatUint(n, 10) != v {
				return errRevision
			}
		}
		if r.To == "" || r.From == "WORKTREE" || r.To == "0" {
			return errRevision
		}
		if r.From == "" {
			n, _ := strconv.ParseInt(r.To, 10, 64)
			r.From = strconv.FormatInt(n-1, 10)
		}
		return nil
	}
	ids := []string{}
	if r.From != "" {
		ids = append(ids, r.From)
	}
	if r.To != "WORKTREE" {
		ids = append(ids, r.To)
	}
	for _, id := range ids {
		if !historyOID.MatchString(id) {
			return errRevision
		}
	}
	if r.From == "" {
		line, err := runGit(ctx, root, "", 1<<20, "rev-list", "--parents", "-1", r.To, "--")
		if err != nil {
			return err
		}
		words := strings.Fields(line)
		if len(words) == 0 || words[0] != r.To {
			return errRevision
		}
		if len(words) > 1 {
			r.From = words[1]
		}
	} else {
		raw, err := runGit(ctx, root, strings.Join(ids, "\n")+"\n", 1024, "cat-file", "--batch-check=%(objecttype)")
		if err != nil {
			return err
		}
		if strings.ReplaceAll(raw, "\r", "") != strings.Repeat("commit\n", len(ids)) {
			return errRevision
		}
	}
	return nil
}

func historyPath(path string) bool {
	if path == "" || strings.ContainsAny(path, "\\:\x00") || !utf8.ValidString(path) {
		return false
	}
	for part := range strings.SplitSeq(path, "/") {
		if part == "" || part == "." || part == ".." || strings.EqualFold(part, ".svn") || strings.EqualFold(part, ".git") {
			return false
		}
	}
	return true
}

func (r historyRange) gitDiff(ctx context.Context, root string, paths []string) (string, error) {
	args := []string{"diff"}
	if r.From == "" {
		args = []string{"diff-tree", "--root", "-r", "--no-commit-id"}
	}
	args = append(args, "--no-ext-diff", "--no-textconv", "--no-color", "--no-relative", "--ignore-submodules=none", "--find-renames")
	limit := 8 << 20
	if len(paths) > 0 {
		args = append(args, "--patch", "--unified=6")
		limit = 2 << 20
	} else {
		args = append(args, "--name-status", "-z")
	}
	if r.From != "" {
		args = append(args, r.From)
	}
	if r.To != "WORKTREE" {
		args = append(args, r.To)
	}
	return runGit(ctx, root, "", limit, append(append(args, "--"), paths...)...)
}

func gitHistoryFiles(raw string) ([]gitFile, error) {
	files := []gitFile{}
	fields := strings.Split(raw, "\x00")
	for len(fields) > 1 {
		if fields[0] == "" {
			return nil, errRevision
		}
		f := gitFile{Kind: fields[0][:1], Path: fields[1]}
		fields = fields[2:]
		if f.Kind == "R" || f.Kind == "C" {
			if len(fields) == 0 {
				return nil, errRevision
			}
			f.From, f.Path = f.Path, fields[0]
			fields = fields[1:]
		}
		if !historyPath(f.Path) || (f.From != "" && !historyPath(f.From)) {
			f.Blocked = "此路径无法在本机显示差异"
		}
		files = append(files, f)
	}
	return files, nil
}

func (r historyRange) svnBase(ctx context.Context, root string) (string, error) {
	if r.To == "WORKTREE" {
		return "", nil
	}
	info, err := svnInfoFor(ctx, root, []string{"."})
	if err != nil {
		return "", err
	}
	base := strings.TrimSuffix(info["."].URL, "/")
	if base == "" {
		return "", errors.New("无法定位 SVN 工作副本地址")
	}
	return base, nil
}

func (r historyRange) svnDiff(ctx context.Context, root, base, path string) (string, error) {
	args := []string{"diff"}
	limit := 8 << 20
	if path == "" {
		args = append(args, "--summarize", "--xml")
	} else {
		args = append(args, "--internal-diff", "--depth", "empty")
		limit = 2 << 20
	}
	if r.To == "WORKTREE" {
		if path == "" {
			path = "."
		}
		return runSvn(ctx, root, "", limit, append(args, "-r", r.From, "--", svnTarget(path))...)
	}
	// Use two explicit repository targets. This works even for a deleted file,
	// a path absent from a sparse checkout, or the first revision of a directory.
	target := base
	if path != "" && path != "." {
		for part := range strings.SplitSeq(path, "/") {
			target += "/" + url.PathEscape(part)
		}
	}
	return runSvn(ctx, root, "", limit, append(args, "--old="+target+"@"+r.From, "--new="+target+"@"+r.To)...)
}

func svnHistoryFiles(raw, base string) ([]gitFile, error) {
	var data struct {
		Paths []struct {
			Kind  string `xml:"kind,attr"`
			Item  string `xml:"item,attr"`
			Props string `xml:"props,attr"`
			Name  string `xml:",chardata"`
		} `xml:"paths>path"`
	}
	if err := xml.Unmarshal([]byte(raw), &data); err != nil {
		return nil, err
	}
	files := []gitFile{}
	for _, p := range data.Paths {
		name := p.Name
		if base != "" {
			if name == base {
				name = "."
			} else {
				if !strings.HasPrefix(name, base+"/") {
					return nil, errors.New("文件不在当前 SVN 路径下")
				}
				unescaped, err := url.PathUnescape(name[len(base)+1:])
				if err != nil {
					return nil, err
				}
				name = unescaped
			}
		} else {
			name = filepath.ToSlash(name)
		}
		kind := map[string]string{"added": "A", "deleted": "D", "modified": "M", "replaced": "T", "none": "P"}[p.Item]
		if kind == "" {
			kind = "M"
		}
		f := gitFile{Kind: kind, Path: name, SVN: &svnChange{Dir: p.Kind == "dir", Props: p.Props == "modified"}}
		if name != "." && !historyPath(name) {
			f.Blocked = "此路径无法在本机显示差异"
		}
		files = append(files, f)
	}
	slices.SortStableFunc(files, func(a, b gitFile) int {
		if a.SVN.Dir != b.SVN.Dir {
			if a.SVN.Dir {
				return 1
			}
			return -1
		}
		return strings.Compare(a.Path, b.Path)
	})
	return files, nil
}

func (b *Board) HistoryFiles(ctx context.Context, root string, pair historyRange) (historyChanges, error) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	var out historyChanges
	svn, err := historyRoot(ctx, root, pair.Provider)
	if err != nil {
		return out, err
	}
	if err = pair.resolve(ctx, root, svn); err != nil {
		return out, err
	}
	out.Base = pair.From
	if svn {
		base, err := pair.svnBase(ctx, root)
		if err != nil {
			return out, err
		}
		raw, err := pair.svnDiff(ctx, root, base, "")
		if err != nil {
			return out, err
		}
		out.Files, err = svnHistoryFiles(raw, base)
		// Some clients report root property changes in --summarize for a
		// clean working copy. Only include that row if the patch exists.
		if err == nil && pair.To == "WORKTREE" {
			for i, f := range out.Files {
				if f.Path == "." && f.Kind == "P" {
					diff, checkErr := pair.svnDiff(ctx, root, base, ".")
					if checkErr == nil && diff == "" {
						out.Files = slices.Delete(out.Files, i, i+1)
					}
					break
				}
			}
		}
		return out, err
	}
	raw, err := pair.gitDiff(ctx, root, nil)
	if err != nil {
		return out, err
	}
	out.Files, err = gitHistoryFiles(raw)
	return out, err
}

func (b *Board) HistoryPatch(ctx context.Context, root string, pair historyRange, path, previous string) (gitPatch, error) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	svn, err := historyRoot(ctx, root, pair.Provider)
	if err != nil {
		return gitPatch{}, err
	}
	if (!historyPath(path) && !(svn && path == ".")) || (previous != "" && !historyPath(previous)) {
		return gitPatch{}, errors.New("无效的历史文件路径")
	}
	if err = pair.resolve(ctx, root, svn); err != nil {
		return gitPatch{}, err
	}
	var text string
	if svn {
		base, baseErr := pair.svnBase(ctx, root)
		if baseErr != nil {
			return gitPatch{}, baseErr
		}
		text, err = pair.svnDiff(ctx, root, base, path)
	} else {
		paths := []string{path}
		if previous != "" {
			paths = append(paths, previous)
		}
		text, err = pair.gitDiff(ctx, root, paths)
	}
	if errors.Is(err, errGitLarge) || errors.Is(err, errSvnLarge) || strings.Count(text, "\n") > 15000 {
		return gitPatch{Note: "差异过大，已省略内容"}, nil
	}
	if err != nil {
		return gitPatch{}, err
	}
	patch := gitPatch{Text: text}
	if svn {
		// SVN on Windows writes path headers in the local code page, but
		// leaves hunk contents in their original encoding. The path is
		// already available from --xml, so don't decode it a second time.
		if at := strings.Index(text, "\nProperty changes on: "); at >= 0 {
			_, props, _ := strings.Cut(text[at+1:], "\n")
			patch.Properties = "Property changes on: " + path + "\n" + props
			patch.Text = text[:at]
		}
		if at := strings.Index(patch.Text, "\n@@ "); at >= 0 {
			patch.Text = patch.Text[at+1:]
		} else {
			patch.Text = ""
		}
	}
	if !utf8.ValidString(patch.Text) || !utf8.ValidString(patch.Properties) || strings.ContainsRune(text, 0) || strings.Contains(text, "\nBinary files ") || strings.Contains(text, "\nCannot display: file marked as a binary type.") {
		return gitPatch{Note: "二进制或非 UTF-8 文件，无法显示文本差异"}, nil
	}
	return patch, nil
}
