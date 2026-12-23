package main

import (
	"crypto/sha1"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// Some app-server versions emit item/started only after the file has
// landed. Recover a missed before-image only if both complete Git blob
// IDs from the server's net diff agree. Never apply patch text to disk.
func (v fileVersion) blobID() string {
	if !v.exists {
		return strings.Repeat("0", 40)
	}
	h := sha1.New()
	fmt.Fprintf(h, "blob %d\x00", len(v.data))
	h.Write(v.data)
	return fmt.Sprintf("%x", h.Sum(nil))
}

var undoIndex = regexp.MustCompile("(?m)^index ([0-9a-f]{40})\\.\\.([0-9a-f]{40})(?: |\\r?$)")
var undoHunk = regexp.MustCompile("^@@ -[0-9]+(?:,[0-9]+)? \\+([0-9]+)(,0|,[0-9]+)? @@")

func beforeFromPatch(after []byte, patch string) []byte {
	lines := strings.SplitAfter(string(after), "\n")
	var out strings.Builder
	position := 0
	hunk := false
	for line := range strings.SplitAfterSeq(patch, "\n") {
		if line == "" {
			continue
		}
		if header := undoHunk.FindStringSubmatch(line); header != nil {
			index, err := strconv.Atoi(header[1])
			if header[2] != ",0" {
				index--
			}
			if err != nil || index < position || index > len(lines) {
				return nil
			}
			for _, raw := range lines[position:index] {
				out.WriteString(raw)
			}
			position = index
			hunk = true
		} else if hunk {
			switch line[0] {
			case ' ', '+':
				if position >= len(lines) {
					return nil
				}
				if line[0] == ' ' {
					out.WriteString(lines[position])
				}
				position++
			case '-':
				out.WriteString(line[1:])
			}
		}
	}
	for _, raw := range lines[position:] {
		out.WriteString(raw)
	}
	return []byte(out.String())
}

func (t *turnUndo) verifyDiff() {
	for _, part := range strings.Split(t.diff, "\ndiff --git ") {
		header, _, _ := strings.Cut(part, "\n@@ ")
		ids := undoIndex.FindStringSubmatch(header)
		if ids == nil {
			continue
		}
		var from, to string
		for line := range strings.SplitSeq(header, "\n") {
			marker, path, _ := strings.Cut(line, " ")
			path, _, _ = strings.Cut(path, "\t")
			if decoded, err := strconv.Unquote(path); err == nil {
				path = decoded
			}
			switch marker {
			case "---":
				from = strings.TrimPrefix(path, "a/")
			case "+++":
				to = strings.TrimPrefix(path, "b/")
			}
		}
		if from != to && from != "/dev/null" && to != "/dev/null" {
			continue
		}
		if to == "/dev/null" {
			to = from
		}
		path := projectRelativePath(t.cwd, to)
		f := t.files[path]
		if f == nil || t.blocked[path] {
			continue
		}
		if f.after.blobID() != ids[2] {
			t.blocked[path] = true
			continue
		}
		if f.before.blobID() == ids[1] {
			continue
		}
		// Reject concurrent changes rather than guessing which edits belonged
		// to the user. Only fill in a snapshot when both reads were identical.
		if !f.before.same(f.after) {
			t.blocked[path] = true
			continue
		}
		var before fileVersion
		if ids[1] != strings.Repeat("0", 40) {
			before = fileVersion{true, f.after.mode, beforeFromPatch(f.after.data, part)}
			if !f.after.exists {
				before.mode = 0644
			}
			if before.blobID() != ids[1] {
				before.data = []byte(strings.TrimSuffix(string(before.data), "\n"))
			}
		}
		if len(before.data) <= projectTextLimit && t.size+len(before.data) <= undoMemoryLimit && before.blobID() == ids[1] {
			f.before = before
			t.size += len(before.data)
		}
	}
	t.diff = ""
}
