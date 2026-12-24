package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
)

type referenceArgs struct {
	ThreadID, Query, Cursor string
	Limit                   int
}
type referenceCursor struct {
	Page   string `json:"p,omitempty"`
	Offset int    `json:"o,omitempty"`
	Scope  string `json:"s"`
}
type referencePage struct {
	Data []struct {
		ID        string
		StartedAt int64
		Items     []struct {
			Type, Phase, Text string
			Content           json.RawMessage
		}
	}
	NextCursor string
}

// Board appends these blocks after the actual prompt. Skip the entire suffix
// so a file containing a closing marker cannot leak the remainder of the file.
var attachmentStart = regexp.MustCompile(`(?m)^\[(?:(?:文本附件|本地文件|引用会话) "(?:[^"\\\n]|\\.)*"|引用回复)\]\n`)

func referencePrompt(text string) string {
	text = strings.TrimSpace(strings.ReplaceAll(text, "\r\n", "\n"))
	if strings.HasPrefix(text, "# Files mentioned by the user:") {
		if _, body, ok := strings.Cut(text, "\n## My request:"); ok {
			text = body
		}
	}
	if match := attachmentStart.FindStringIndex(text); match != nil {
		text = text[:match[0]]
	}
	return strings.TrimSpace(text)
}

func (p referencePage) text(query string) string {
	var turns []string
	for _, turn := range p.Data {
		var lines []string
		for _, item := range turn.Items {
			switch item.Type {
			case "userMessage":
				// Other item types, such as reasoning, use unrelated content schemas.
				var parts []struct{ Type, Text string }
				if json.Unmarshal(item.Content, &parts) != nil {
					continue
				}
				for _, part := range parts {
					if part.Type == "text" {
						if text := referencePrompt(part.Text); text != "" {
							lines = append(lines, "用户："+text)
						}
					}
				}
			case "agentMessage":
				if item.Phase != "commentary" && strings.TrimSpace(item.Text) != "" {
					lines = append(lines, "Codex："+item.Text)
				}
			}
		}
		content := strings.Join(lines, "\n")
		if content != "" && (query == "" || strings.Contains(strings.ToLower(content), query)) {
			stamp := ""
			if turn.StartedAt > 0 {
				stamp = " startedAt=" + strconv.FormatInt(turn.StartedAt, 10)
			}
			turns = append(turns, "[turn "+turn.ID+stamp+"]\n"+content)
		}
	}
	return strings.Join(turns, "\n\n")
}

const referenceChunk = 8000

func (c *client) readReference(ctx context.Context, args referenceArgs) (string, error) {
	return readReferencePage(args, func(params object) (referencePage, error) {
		var page referencePage
		result, err := c.call(ctx, "thread/turns/list", params)
		if err == nil {
			err = json.Unmarshal(result, &page)
		}
		if err != nil {
			return page, errors.New("无法读取被引用的会话，请检查原会话是否仍可访问")
		}
		return page, nil
	})
}

// Keep the underlying page cursor while splitting oversized turns. Never drop
// the rest of a long answer, and bound the work of a search without a hit.
func readReferencePage(args referenceArgs, fetch func(object) (referencePage, error)) (string, error) {
	limit := args.Limit
	if limit == 0 {
		limit = 8
	}
	if limit < 1 || limit > 12 {
		return "", errors.New("limit must be between 1 and 12")
	}
	query := strings.ToLower(strings.TrimSpace(args.Query))
	hash := sha256.Sum256([]byte(args.ThreadID + "\x00" + strconv.Itoa(limit) + "\x00" + query))
	scope := base64.RawURLEncoding.EncodeToString(hash[:12])
	var pos referenceCursor
	invalid := errors.New("Invalid cursor. Start again without cursor for this thread, limit and query")
	if args.Cursor != "" {
		buf, err := base64.RawURLEncoding.DecodeString(args.Cursor)
		if err != nil || json.Unmarshal(buf, &pos) != nil || pos.Scope != scope || pos.Offset < 0 {
			return "", invalid
		}
	}
	pos.Scope = scope
	var text []rune
	for i := 0; i < 8; i++ {
		params := object{"threadId": args.ThreadID, "limit": limit, "itemsView": "full", "sortDirection": "desc"}
		if pos.Page != "" {
			params["cursor"] = pos.Page
		}
		page, err := fetch(params)
		if err != nil {
			return "", err
		}
		text = []rune(page.text(query))
		if pos.Offset > len(text) {
			return "", invalid
		}
		text = text[pos.Offset:]
		if len(text) > referenceChunk {
			pos.Offset += referenceChunk
			text = text[:referenceChunk]
			break
		}
		pos.Page, pos.Offset = page.NextCursor, 0
		if len(text) > 0 || pos.Page == "" {
			break
		}
	}
	result := object{"threadId": args.ThreadID, "text": string(text)}
	if pos.Page != "" || pos.Offset > 0 {
		buf, _ := json.Marshal(pos)
		result["nextCursor"] = base64.RawURLEncoding.EncodeToString(buf)
	}
	data, err := json.Marshal(result)
	return string(data), err
}
