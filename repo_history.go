package main

import (
	"context"
	"crypto/sha256"
	"encoding/xml"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const historyPageSize = 100

type historyQuery struct {
	Provider string `json:"provider"`
	Ref      string `json:"ref"`
	Search   string `json:"search"`
	Day      string `json:"day"`
	Zone     string `json:"zone"`
	Cursor   int    `json:"cursor"`
	Snapshot string `json:"snapshot"`
}

type historyEntry struct {
	ID      string   `json:"id"`
	Parents []string `json:"parents,omitempty"`
	Author  string   `json:"author"`
	Time    int64    `json:"time"`
	Message string   `json:"message"`
}

type historyPage struct {
	Entries  []historyEntry    `json:"entries"`
	Next     int               `json:"next"`
	Snapshot string            `json:"snapshot,omitempty"`
	Refs     map[string]string `json:"refs,omitempty"`
	Head     string            `json:"head,omitempty"`
}

var historyOID = regexp.MustCompile(`^(?:[0-9a-f]{40}|[0-9a-f]{64})$`)

func historyRoot(ctx context.Context, root, provider string) (bool, error) {
	if filepath.IsAbs(root) {
		if provider == "svn" {
			if !svnCheckout(root) {
				return false, errSvnChanged
			}
			return true, nil
		}
		if provider == "" && svnRoot(root) == filepath.Clean(root) {
			return true, nil
		}
		if provider != "" && provider != "git" {
			return false, errors.New("未知的版本控制系统")
		}
		top, err := runGit(ctx, root, "", 32768, "rev-parse", "--show-toplevel")
		if err != nil {
			return false, err
		}
		top = filepath.Clean(strings.TrimRight(top, "\r\n"))
		if top == filepath.Clean(root) {
			return false, nil
		}
		// Git for Windows can expand an 8.3 path. Accept aliases only when
		// both names still identify the same directory.
		requested, rootErr := os.Stat(root)
		actual, topErr := os.Stat(top)
		if rootErr == nil && topErr == nil && requested.IsDir() && os.SameFile(requested, actual) {
			return false, nil
		}
	}
	return false, errors.New("版本库根目录已变化，请刷新")
}

// Bind paging to the same graph. An offset into a rewritten history can
// silently duplicate or skip commits and connect unrelated graph lanes.
func historyRefs(ctx context.Context, root string) (historyPage, error) {
	var p historyPage
	raw, err := runGit(ctx, root, "", 8<<20, "for-each-ref", "--format=%(refname)%00%(objectname)%00%(*objectname)%00%(symref)", "refs/heads", "refs/remotes", "refs/tags")
	if err != nil {
		return p, err
	}
	head, err := runGit(ctx, root, "", 1024, "rev-parse", "--revs-only", "HEAD")
	if err != nil {
		return p, err
	}
	p.Head = strings.TrimSpace(head)
	p.Snapshot = fmt.Sprintf("%x", sha256.Sum256([]byte(head+raw)))
	p.Refs = map[string]string{}
	for line := range strings.SplitSeq(raw, "\n") {
		fields := strings.Split(strings.TrimSuffix(line, "\r"), "\x00")
		if len(fields) != 4 || fields[3] != "" || !utf8.ValidString(fields[0]) {
			continue
		}
		oid := fields[1]
		if fields[2] != "" {
			oid = fields[2]
		}
		p.Refs[fields[0]] = oid
	}
	return p, nil
}

func gitLogPage(ctx context.Context, root string, q historyQuery, p historyPage, n int) ([]historyEntry, error) {
	args := []string{"log", "--no-show-signature", "--no-notes", "--topo-order", "-z", "--format=%H%x00%P%x00%an%x00%at%x00%B", "--max-count=" + strconv.Itoa(n), "--skip=" + strconv.Itoa(q.Cursor)}
	if q.Ref != "" {
		oid, ok := p.Refs[q.Ref]
		if !ok || !historyOID.MatchString(oid) || strings.HasPrefix(q.Ref, "refs/tags/") {
			return nil, errors.New("此分支已不存在，请重新选择")
		}
		args = append(args, oid)
	} else {
		args = append(args, "--branches", "--remotes", "--tags")
		if p.Head != "" {
			args = append(args, p.Head)
		}
	}
	raw, err := runGit(ctx, root, "", 16<<20, append(args, "--")...)
	if err != nil || raw == "" {
		return nil, err
	}
	fields := strings.Split(strings.TrimSuffix(raw, "\x00"), "\x00")
	if len(fields)%5 != 0 {
		return nil, errors.New("无法解析 Git 提交记录")
	}
	entries := make([]historyEntry, 0, len(fields)/5)
	for len(fields) > 0 {
		at, err := strconv.ParseInt(fields[3], 10, 64)
		if err != nil || !historyOID.MatchString(fields[0]) {
			return nil, errors.New("Git 提交记录格式异常")
		}
		entries = append(entries, historyEntry{ID: fields[0], Parents: strings.Fields(fields[1]), Author: fields[2], Time: at * 1000, Message: strings.TrimRight(fields[4], "\r\n")})
		fields = fields[5:]
	}
	return entries, nil
}

func svnLogPage(ctx context.Context, root string, cursor, n int) ([]historyEntry, error) {
	start := "HEAD"
	if cursor > 0 {
		start = strconv.Itoa(cursor)
	}
	raw, err := runSvn(ctx, root, "", 16<<20, "log", "--xml", "--stop-on-copy", "--limit", strconv.Itoa(n), "-r", start+":0", "--", ".")
	if err != nil {
		return nil, err
	}
	var data struct {
		Entries []struct {
			Revision int    `xml:"revision,attr"`
			Author   string `xml:"author"`
			Date     string `xml:"date"`
			Message  string `xml:"msg"`
		} `xml:"logentry"`
	}
	if err = xml.Unmarshal([]byte(raw), &data); err != nil {
		return nil, err
	}
	entries := make([]historyEntry, 0, len(data.Entries))
	for _, record := range data.Entries {
		if record.Revision == 0 {
			continue
		}
		at, _ := time.Parse(time.RFC3339Nano, record.Date)
		entry := historyEntry{ID: strconv.Itoa(record.Revision), Author: record.Author, Message: record.Message}
		if !at.IsZero() {
			entry.Time = at.UnixMilli()
		}
		entries = append(entries, entry)
	}
	return entries, nil
}

func (b *Board) RepoHistory(ctx context.Context, root string, q historyQuery) (historyPage, error) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	var p historyPage
	svn, err := historyRoot(ctx, root, q.Provider)
	if err != nil {
		return p, err
	}
	if q.Cursor < 0 || q.Cursor > 1<<40 {
		return p, errors.New("无效的历史位置")
	}
	if !svn {
		p, err = historyRefs(ctx, root)
		if err != nil {
			return p, err
		}
		if q.Cursor != 0 && p.Snapshot != q.Snapshot {
			return p, errors.New("分支或标签已变化，请刷新提交历史")
		}
		if p.Head == "" && len(p.Refs) == 0 {
			p.Entries = []historyEntry{}
			return p, nil
		}
	}
	zone := time.Local
	if q.Day != "" && q.Zone != "" {
		zone, err = time.LoadLocation(q.Zone)
		if err != nil {
			return p, errors.New("无法识别日期筛选时区")
		}
	}
	needle := strings.ToLower(strings.TrimSpace(q.Search))
	limit := historyPageSize
	// Search beyond the visible page, but bound the work of one request.
	if needle != "" || q.Day != "" {
		limit = 1000
	}
	var rows []historyEntry
	if svn {
		rows, err = svnLogPage(ctx, root, q.Cursor, limit+1)
	} else {
		rows, err = gitLogPage(ctx, root, q, p, limit+1)
	}
	if err != nil {
		return p, err
	}
	p.Entries = []historyEntry{}
	for i, row := range rows {
		if len(p.Entries) == historyPageSize || i == limit {
			p.Next = q.Cursor + i
			if svn {
				p.Next, _ = strconv.Atoi(row.ID)
			}
			break
		}
		if q.Day != "" && time.UnixMilli(row.Time).In(zone).Format(time.DateOnly) != q.Day {
			continue
		}
		if needle != "" && !strings.Contains(strings.ToLower(row.Author+"\n"+row.Message+"\n"+row.ID), needle) && !(svn && "r"+row.ID == needle) {
			continue
		}
		p.Entries = append(p.Entries, row)
	}
	if q.Cursor > 0 {
		p.Refs = nil
	}
	return p, nil
}

// The only history write creates a new local name. Neither command switches
// branches, replaces an existing ref, or updates a remote.
func (b *Board) CreateHistoryRef(ctx context.Context, root, id, kind, name string) error {
	if !b.gitWrite.TryLock() {
		return errGitBusy
	}
	defer b.gitWrite.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	svn, err := historyRoot(ctx, root, "git")
	if err != nil {
		return err
	}
	if svn || !historyOID.MatchString(id) || name == "" || strings.HasPrefix(name, "-") || name == "HEAD" || len(name) > 512 {
		return errors.New("请选择 Git 提交并填写有效的名称")
	}
	var args []string
	switch kind {
	case "branch":
		args = []string{"branch", "--no-track", "--", name, id}
	case "tag":
		args = []string{"tag", "--no-sign", "--", name, id}
	default:
		return errors.New("未知的引用类型")
	}
	if _, err = runGit(ctx, root, "", 2048, "cat-file", "-e", id+"^{commit}"); err != nil {
		return err
	}
	_, err = runGit(ctx, root, "", 4096, args...)
	return err
}
