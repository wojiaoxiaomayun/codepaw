package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

// A folder is a node in the same hierarchy as a document. Stable IDs keep
// references independent of display names. Only metadata goes to WebView.
const resourceSchema = `
CREATE TABLE resources(id TEXT PRIMARY KEY,revision TEXT NOT NULL,parent TEXT REFERENCES resources(id),body TEXT NOT NULL CHECK(json_valid(body)));
CREATE TABLE resource_relations(source TEXT NOT NULL REFERENCES resources ON DELETE CASCADE, target TEXT NOT NULL REFERENCES resources, PRIMARY KEY(source,target));
CREATE TABLE credentials(id TEXT PRIMARY KEY, endpoint TEXT NOT NULL, protected BLOB NOT NULL);
`

func init() { snapshotQueries["resources"] = "SELECT body FROM resources ORDER BY rowid" }

type resourceField struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}
type resource struct {
	ID          string          `json:"id"`
	Revision    string          `json:"revision"`
	Parent      string          `json:"parent"`
	Name        string          `json:"name"`
	Kind        string          `json:"kind"`
	Text        string          `json:"text"`
	Environment string          `json:"environment,omitempty"` // Kept for records created with the old templates.
	Fields      []resourceField `json:"fields"`
	Refs        []string        `json:"refs"`
	Tags        string          `json:"tags"`
	Favorite    bool            `json:"favorite"`
	Endpoint    string          `json:"endpoint"`
	Credential  string          `json:"credential"`
}

func validateEndpoint(addr string) error {
	u, e := url.Parse(addr)
	if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || u.RawQuery != "" {
		return errors.New("请输入固定 HTTPS 地址，不含账号、查询参数或片段")
	}
	return nil
}

func (b *Board) SaveResource(item resource, secret string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	item.Name = strings.TrimSpace(item.Name)
	if item.Kind == "" {
		item.Kind = "资源"
	}
	if item.Refs == nil {
		item.Refs = []string{}
	}
	if item.Fields == nil {
		item.Fields = []resourceField{}
	}
	if item.Name == "" || item.ID == "" || len(item.Text) > 500000 {
		return errors.New("请填写资源名称，正文不能超过 500 KB")
	}
	if item.Endpoint != "" {
		if err = validateEndpoint(item.Endpoint); err != nil {
			return err
		}
	}
	var encrypted []byte
	if secret != "" {
		if item.Endpoint == "" || strings.ContainsAny(secret, "\r\n") {
			return errors.New("凭据需要绑定一个固定 HTTPS 地址")
		}
		encrypted, err = protectCredential([]byte(secret), false)
		if err != nil {
			return errors.New("无法保护凭据")
		}
		item.Credential = uuid.NewString()
	}
	return s.write(func(tx *sql.Tx) error {
		prev := item.Revision
		item.Revision = uuid.NewString()
		var old resource
		if prev != "" {
			var raw string
			if tx.QueryRow("SELECT body FROM resources WHERE id=? AND revision=?", item.ID, prev).Scan(&raw) != nil || json.Unmarshal([]byte(raw), &old) != nil {
				return errConflict
			}
			if (old.Kind == "分组") != (item.Kind == "分组") {
				return errors.New("分组类型不能更改")
			}
		}
		if item.Kind == "分组" && (len(item.Refs) > 0 || item.Endpoint != "") {
			return errors.New("分组只能用于组织资源")
		}
		if item.Parent != "" {
			var n int
			err := tx.QueryRow(`WITH RECURSIVE parents AS (SELECT id,parent FROM resources WHERE id=? AND body->>'kind'='分组' UNION SELECT r.id,r.parent FROM resources r JOIN parents p ON p.parent=r.id) SELECT count(*) FROM parents WHERE id=? OR id=?`, item.Parent, item.Parent, item.ID).Scan(&n)
			if err != nil {
				return err
			}
			if n != 1 || item.Parent == item.ID {
				return errors.New("分组不存在或产生了循环")
			}
		}
		if secret != "" {
			if _, err := tx.Exec("INSERT INTO credentials VALUES(?,?,?)", item.Credential, item.Endpoint, encrypted); err != nil {
				return err
			}
		} else if item.Credential != "" {
			// Explicitly reusing another binding is only valid for the same URL.
			var endpoint string
			if tx.QueryRow("SELECT endpoint FROM credentials WHERE id=?", item.Credential).Scan(&endpoint) != nil || endpoint != item.Endpoint {
				return errors.New("访问地址已变化，请重新绑定凭据")
			}
		}
		raw, err := json.Marshal(item)
		if err != nil {
			return err
		}
		if prev == "" {
			err = changed(tx.Exec("INSERT OR IGNORE INTO resources VALUES(?,?,NULLIF(?,''),?)", item.ID, item.Revision, item.Parent, string(raw)))
		} else {
			err = changed(tx.Exec("UPDATE resources SET revision=?,parent=NULLIF(?,''),body=? WHERE id=? AND revision=?", item.Revision, item.Parent, string(raw), item.ID, prev))
		}
		if err != nil {
			return err
		}
		if _, err = tx.Exec("DELETE FROM resource_relations WHERE source=?", item.ID); err != nil {
			return err
		}
		for _, id := range item.Refs {
			var kind string
			if tx.QueryRow("SELECT body->>'kind' FROM resources WHERE id=?", id).Scan(&kind) != nil || kind == "分组" {
				return errors.New("关联资源已失效，请移除或替换")
			}
			var cycle int
			if err = tx.QueryRow(`WITH RECURSIVE deps(id) AS (VALUES(?) UNION SELECT r.target FROM resource_relations r JOIN deps d ON r.source=d.id) SELECT count(*) FROM deps WHERE id=?`, id, item.ID).Scan(&cycle); err != nil {
				return err
			}
			if cycle > 0 {
				return errors.New("资源存在循环引用")
			}
			if _, err = tx.Exec("INSERT INTO resource_relations VALUES(?,?)", item.ID, id); err != nil {
				return err
			}
		}
		return dropUnboundCredentials(tx)
	})
}
func dropUnboundCredentials(tx *sql.Tx) error {
	_, err := tx.Exec("DELETE FROM credentials WHERE NOT EXISTS (SELECT 1 FROM resources WHERE body->>'credential'=credentials.id)")
	return err
}

func (b *Board) DeleteResource(id, revision string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		var used bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM todos t, json_each(t.body,'$.resourceIds') r WHERE r.value=?)`, id).Scan(&used); err != nil {
			return err
		}
		if used {
			return errors.New("资源仍被待办引用，请先移除关联")
		}
		result, err := tx.Exec("DELETE FROM resources WHERE id=? AND revision=?", id, revision)
		if err != nil {
			return errors.New("该分组非空或资源仍被引用，请先移除关联")
		}
		if err = changed(result, nil); err != nil {
			return err
		}
		return dropUnboundCredentials(tx)
	})
}

// A fixed, explicitly bound, read-only source. No direct credential getter,
// arbitrary URL override, redirects or shell interpolation.
func (s *workspaceStore) readSource(ctx context.Context, id, revision string) (string, error) {
	var endpoint, credential string
	var sealed []byte
	err := s.db.QueryRow(`SELECT body->>'endpoint',body->>'credential',protected
		FROM resources r LEFT JOIN credentials c
		ON c.id=r.body->>'credential' AND c.endpoint=r.body->>'endpoint'
		WHERE r.id=? AND revision=?`, id, revision).Scan(&endpoint, &credential, &sealed)
	if err != nil {
		return "", errConflict
	}
	if credential != "" && len(sealed) == 0 {
		return "", errors.New("本机凭据缺失，请重新绑定")
	}
	if err = validateEndpoint(endpoint); err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, "GET", endpoint, nil)
	if err != nil {
		return "", err
	}
	var key []byte
	if len(sealed) > 0 {
		key, err = protectCredential(sealed, true)
		if err != nil {
			return "", errors.New("本机凭据不可用，请重新配置")
		}
		req.Header.Set("Authorization", string(key))
	}
	client := http.Client{Timeout: 25 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return "", errors.New("读取只读数据源失败，请检查连接和授权")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return "", fmt.Errorf("只读数据源返回 HTTP %d", res.StatusCode)
	}
	const limit = 128 << 10
	p, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || len(p) > limit || !utf8.Valid(p) || strings.TrimSpace(string(p)) == "" {
		return "", errors.New("数据为空、非文本或超出 128 KiB，请缩小数据范围")
	}
	text := string(p)
	if len(key) > 0 {
		parts := strings.Fields(string(key))
		if len(parts) == 0 || strings.Contains(text, parts[len(parts)-1]) {
			return "", errors.New("响应包含凭据，已拦截")
		}
	}
	return text, nil
}
