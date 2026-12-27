package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
)

// A folder is a node in the same hierarchy as a document. Stable IDs keep
// references independent of display names.
const resourceSchema = `
CREATE TABLE resources(id TEXT PRIMARY KEY,revision TEXT NOT NULL,parent TEXT REFERENCES resources(id),body TEXT NOT NULL CHECK(json_valid(body)));
CREATE TABLE resource_relations(source TEXT NOT NULL REFERENCES resources ON DELETE CASCADE, target TEXT NOT NULL REFERENCES resources, PRIMARY KEY(source,target));
CREATE TABLE credentials(id TEXT PRIMARY KEY, endpoint TEXT NOT NULL, protected BLOB NOT NULL);
`

// v6. The URL was already in the text of a resource. Retain it as an editable
// field, never the protected value or its binding. Historical runs stay intact.
const retireResourceSources = `
UPDATE resources SET body=json_set(body,'$.fields',json('[]'))
WHERE body->>'endpoint'<>'' AND body->>'fields' IS NULL;
UPDATE resources SET body=json_insert(body, '$.fields[#]', json_object(
    'name', CASE WHEN EXISTS (SELECT 1 FROM json_each(resources.body,'$.fields') f
                               WHERE f.value->>'name'='地址') THEN '原地址' ELSE '地址' END,
    'value',body->>'endpoint'))
WHERE body->>'endpoint'<>''
  AND NOT EXISTS (SELECT 1 FROM json_each(resources.body,'$.fields') f
                  WHERE f.value->>'value'=resources.body->>'endpoint');
UPDATE resources SET body=json_remove(body,'$.endpoint','$.credential')
WHERE json_type(body,'$.endpoint') IS NOT NULL OR json_type(body,'$.credential') IS NOT NULL;

-- An empty approval blocks manual starts, retries and resume until SaveTask
-- confirms the new inputs. Do not turn manual tasks into paused schedules.
UPDATE tasks SET next=0,body=json_set(body,'$.next',0,'$.plan.paused',json('true'))
WHERE body->>'fetch'=1 AND json_extract(body,'$.plan.kind')<>'';
UPDATE tasks SET body=json_set(body,'$.approval','') WHERE body->>'fetch'=1;
UPDATE tasks SET body=json_remove(body,'$.fetch') WHERE json_type(body,'$.fetch') IS NOT NULL;
DROP TABLE IF EXISTS credentials;
`

func init() {
	snapshotQueries["resources"] = "SELECT json_remove(body, '$.mcp.protected') FROM resources ORDER BY rowid"
}

type resourceField struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}
type resource struct {
	ID          string              `json:"id"`
	Revision    string              `json:"revision"`
	Parent      string              `json:"parent"`
	Name        string              `json:"name"`
	Kind        string              `json:"kind"`
	Text        string              `json:"text"`
	Environment string              `json:"environment,omitempty"` // Kept for records created with the old templates.
	Fields      []resourceField     `json:"fields"`
	Refs        []string            `json:"refs"`
	Params      []parameter         `json:"params,omitempty"`
	Tags        string              `json:"tags"`
	Favorite    bool                `json:"favorite"`
	Skill       *skillInfo          `json:"skill,omitempty"`
	MCP         *mcpSpec            `json:"mcp,omitempty"`
	MCPTools    map[string][]string `json:"mcpTools,omitempty"`
	Edits       *skillEdits         `json:"skillEdits,omitempty"` // Consumed before storing the resource.
}

func (b *Board) SaveResource(item resource) error {
	return b.saveResource(item, nil, nil)
}

func (b *Board) saveResource(item resource, check, after func(*sql.Tx) error) error {
	if item.ID == "codepaw:skill" || item.ID == "codepaw:mcp" {
		return errors.New("内置资源不可修改")
	}
	s, err := b.library()
	if err != nil {
		return err
	}
	if err := validateResource(&item); err != nil {
		return err
	}
	var files skillSwap
	err = s.write(func(tx *sql.Tx) error {
		if check != nil {
			if err := check(tx); err != nil {
				return err
			}
		}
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
			if (old.Kind == "Skill") != (item.Kind == "Skill") {
				return errors.New("已保存的技能不能转换类型")
			}
			if (old.Kind == "MCP") != (item.Kind == "MCP") || (old.MCP != nil && (item.MCP == nil || item.MCP.Source != old.MCP.Source)) {
				return errors.New("不能更改已保存的 MCP 来源")
			}
		}
		if item.Kind == "分组" && len(item.Refs) > 0 {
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
		if err := validateMCPResource(tx, &item, old); err != nil {
			return err
		}
		if item.Kind == "Skill" {
			if err := b.prepareSkill(s, &item, old, &files); err != nil {
				return err
			}
		} else if item.Skill != nil || item.Edits != nil {
			return errors.New("普通资源不能附带技能包")
		}
		if err := storeResourceTx(tx, item, prev); err != nil {
			return err
		}
		if after != nil {
			if err := after(tx); err != nil {
				return err
			}
		}
		return files.apply()
	})
	return files.finish(err)
}

func validateResource(item *resource) error {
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
	if len(item.Params) > 0 && (item.Kind == "分组" || item.Kind == "Skill" || item.Kind == "MCP") {
		return errors.New("仅普通资源支持变量")
	}
	if err := checkParameters(item.Params); err != nil {
		return err
	}
	if item.Name == "" || item.ID == "" || len(item.Text) > 500000 {
		return errors.New("请填写资源名称，正文不能超过 500 KB")
	}
	return nil
}

// All dependencies must already be present in the same transaction.
func storeResourceTx(tx *sql.Tx, item resource, prev string) error {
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
	for _, id := range withDefaults(item.Refs, item.Params) {
		var kind string
		if tx.QueryRow("SELECT body->>'kind' FROM resources WHERE id=?", id).Scan(&kind) != nil || kind == "分组" || (item.Kind == "Skill" && kind != "MCP") {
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
	if item.Kind != "分组" && item.Skill == nil && item.MCP == nil {
		if _, err := bindParameters(tx, taskDefinition{Refs: []string{item.ID}}, nil, time.Now(), false); err != nil {
			return err
		}
	}
	return nil
}

func (b *Board) DeleteResource(id, revision string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	var files skillSwap
	err = s.write(func(tx *sql.Tx) error {
		var used bool
		var names string
		if err := tx.QueryRow(`SELECT coalesce(group_concat(r.body->>'name', '、'),'')
			FROM role_members m JOIN roles r ON r.id=m.role WHERE m.resource=?`, id).Scan(&names); err != nil {
			return err
		}
		if names != "" {
			return errors.New("资源仍被角色引用，请先移除关联 · " + names)
		}
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM todos t, json_each(t.body,'$.resourceIds') r WHERE r.value=?)`, id).Scan(&used); err != nil {
			return err
		}
		if used {
			return errors.New("资源仍被待办引用，请先移除关联")
		}
		var kind, skillHash string
		if err := tx.QueryRow("SELECT body->>'kind', coalesce(body->>'$.skill.hash','') FROM resources WHERE id=? AND revision=?", id, revision).Scan(&kind, &skillHash); err != nil {
			return errConflict
		}
		result, err := tx.Exec("DELETE FROM resources WHERE id=? AND revision=?", id, revision)
		if err != nil {
			return errors.New("该分组非空或资源仍被引用，请先移除关联")
		}
		if err = changed(result, nil); err != nil {
			return err
		}
		if kind == "Skill" {
			dir, err := s.skillDirectory(id)
			if err != nil {
				return err
			}
			files.dest = dir
			files.expected = skillHash
			return files.apply()
		}
		return nil
	})
	return files.finish(err)
}
