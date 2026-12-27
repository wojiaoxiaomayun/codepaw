package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
)

const roleSchema = `
CREATE TABLE IF NOT EXISTS roles(id TEXT PRIMARY KEY, revision TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)));
CREATE TABLE IF NOT EXISTS role_groups(
 role TEXT NOT NULL REFERENCES roles ON DELETE CASCADE, id TEXT NOT NULL,
 name TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('always','demand')), position INTEGER NOT NULL,
 PRIMARY KEY(role,id), UNIQUE(role,position)
);
CREATE TABLE IF NOT EXISTS role_members(
 role TEXT NOT NULL, group_id TEXT NOT NULL, resource TEXT NOT NULL REFERENCES resources,
 position INTEGER NOT NULL, PRIMARY KEY(role,resource), UNIQUE(role,group_id,position),
 FOREIGN KEY(role,group_id) REFERENCES role_groups(role,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS role_resource ON role_members(resource);
`

const roleQuery = `SELECT json_set(r.body,'$.groups',(
 SELECT json_group_array(json_object('id',g.id,'name',g.name,'mode',g.mode,'members',(
  SELECT json_group_array(m.resource ORDER BY m.position)
  FROM role_members m WHERE m.role=g.role AND m.group_id=g.id
 )) ORDER BY g.position) FROM role_groups g WHERE g.role=r.id
)) FROM roles r`

func init() {
	snapshotQueries["roles"] = roleQuery + " ORDER BY r.rowid"
	snapshotQueries["threadRoles"] = `SELECT json_object('thread',thread,'role',role,'title',title) FROM thread_roles`
}

type rolePart struct {
	Text       string `json:"text,omitempty"`
	GroupID    string `json:"groupId,omitempty"`
	ResourceID string `json:"resourceId,omitempty"`
}
type roleGroup struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Mode    string   `json:"mode"`
	Members []string `json:"members"`
}
type role struct {
	ID          string      `json:"id"`
	Revision    string      `json:"revision"`
	Name        string      `json:"name"`
	Summary     string      `json:"summary"`
	Avatar      string      `json:"avatar"`
	Description []rolePart  `json:"description"`
	Groups      []roleGroup `json:"groups,omitempty"`
	Archived    bool        `json:"archived"`
	Updated     int64       `json:"updated"`
}

func loadRole(q queryOne, id, revision string) (r role, err error) {
	var raw string
	err = q.QueryRow(roleQuery+" WHERE r.id=? AND r.revision=?", id, revision).Scan(&raw)
	if err == sql.ErrNoRows {
		return r, errConflict
	}
	if err == nil {
		err = json.Unmarshal([]byte(raw), &r)
	}
	return
}

// Mirror the library editor's credential check for text entering a generated package.
var roleSecret = regexp.MustCompile(`(?im)(?:api[_-]?key|密码|password|authorization|secret)["']?\s*[:=：]\s*\S{4,}|token["']?\s*=\s*\S{4,}|(?:^|[\s,{])["']?[\w-]*token["']?\s*[:：]\s*["']?[A-Za-z0-9._~+/=-]{16,}|-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:sk-|ghp_)[a-zA-Z0-9_-]{18,}|\bBearer\s+[A-Za-z0-9._~+/=-]{12,}`)

func (r role) inputs(tx *sql.Tx, values paramValues) (bindings, error) {
	return r.bind(tx, values, nil, false)
}

func (r role) bind(tx *sql.Tx, values paramValues, refs []string, required bool) (bindings, error) {
	var inline []string
	groups, members := map[string]bool{}, map[string]bool{}
	for _, g := range r.Groups {
		if g.ID == "" || groups[g.ID] || strings.TrimSpace(g.Name) == "" || (g.Mode != "always" && g.Mode != "demand") {
			return bindings{}, errors.New("请检查分组名称和使用方式")
		}
		groups[g.ID] = true
		for _, id := range g.Members {
			if id == "" || members[id] {
				return bindings{}, errors.New("角色中存在重复或无效的成员")
			}
			members[id] = true
			refs = append(refs, id)
		}
	}
	for _, p := range r.Description {
		switch {
		case p.Text != "" && p.GroupID == "" && p.ResourceID == "":
			inline = append(inline, p.Text)
		case p.Text == "" && groups[p.GroupID] && p.ResourceID == "":
		case p.Text == "" && members[p.ResourceID] && p.GroupID == "":
		default:
			return bindings{}, errors.New("正文中存在失效的分组或资源引用")
		}
	}
	loc, err := workspaceLocation(tx)
	if err != nil {
		return bindings{}, err
	}
	b, err := bindParameters(tx, taskDefinition{Refs: refs}, values, time.Now().In(loc), required, inline...)
	if err != nil {
		return b, err
	}
	for _, item := range b.entries {
		if item.ID == "codepaw:skill" || item.ID == "codepaw:mcp" || (item.Kind == "Skill" && item.Skill == nil) || (item.Kind == "MCP" && item.MCP == nil) {
			return b, fmt.Errorf("无法使用该资源 · %s", item.Name)
		}
	}
	return b, nil
}

func (b *Board) SaveRole(r role) (string, error) {
	s, err := b.library()
	if err != nil {
		return "", err
	}
	if err := validateRole(&r); err != nil {
		return "", err
	}
	prev := r.Revision
	r.Revision = uuid.NewString()
	r.Updated = time.Now().UnixMilli()
	err = s.write(func(tx *sql.Tx) error {
		return saveRoleTx(tx, r, prev)
	})
	if err != nil {
		return "", err
	}
	return r.Revision, nil
}

func validateRole(r *role) error {
	r.Name = strings.TrimSpace(r.Name)
	if r.ID == "" || r.Name == "" {
		return errors.New("请填写角色名称")
	}
	if len([]rune(r.Avatar)) > 16 {
		return errors.New("请使用简短的头像字符")
	}
	if r.Description == nil {
		r.Description = []rolePart{}
	}
	return nil
}

func saveRoleTx(tx *sql.Tx, r role, prev string) error {
	if _, err := r.inputs(tx, nil); err != nil {
		return err
	}
	groups := r.Groups
	r.Groups = nil
	raw, err := json.Marshal(r)
	if err != nil {
		return err
	}
	if len(raw) > 500000 {
		return errors.New("角色内容不能超过 500 KB")
	}
	if prev == "" {
		err = changed(tx.Exec("INSERT OR IGNORE INTO roles VALUES(?,?,?)", r.ID, r.Revision, string(raw)))
	} else {
		err = changed(tx.Exec("UPDATE roles SET revision=?,body=? WHERE id=? AND revision=?", r.Revision, string(raw), r.ID, prev))
	}
	if err != nil {
		return err
	}
	if _, err = tx.Exec("DELETE FROM role_groups WHERE role=?", r.ID); err != nil {
		return err
	}
	for i, g := range groups {
		if _, err = tx.Exec("INSERT INTO role_groups VALUES(?,?,?,?,?)", r.ID, g.ID, g.Name, g.Mode, i); err != nil {
			return err
		}
		for j, id := range g.Members {
			if _, err = tx.Exec("INSERT INTO role_members VALUES(?,?,?,?)", r.ID, g.ID, id, j); err != nil {
				return err
			}
		}
	}
	return nil

}

// SaveRoleNote creates one plain library resource and attaches it to an existing
// group. Both writes roll back if the selected role has changed or no longer
// accepts this resource (for example, due to incompatible template parameters).
func (b *Board) SaveRoleNote(id, revision, groupID string, note resource) (string, error) {
	if revision == "" || note.Revision != "" || note.Kind != "资源" || note.Skill != nil || note.MCP != nil || len(note.Refs) != 0 || strings.TrimSpace(note.Text) == "" || roleSecret.MatchString(note.Name) || roleSecret.MatchString(note.Text) {
		return "", errors.New("请使用不含敏感信息的新建普通资料")
	}
	next := uuid.NewString()
	err := b.saveResource(note, nil, func(tx *sql.Tx) error {
		r, err := loadRole(tx, id, revision)
		if err != nil {
			return err
		}
		for i := range r.Groups {
			g := &r.Groups[i]
			if g.ID == groupID {
				g.Members = append(g.Members, note.ID)
				r.Revision, r.Updated = next, time.Now().UnixMilli()
				return saveRoleTx(tx, r, revision)
			}
		}
		return errors.New("角色分组已失效，请重新查询")
	})
	if err != nil {
		return "", err
	}
	return next, nil
}

const roleUseQuery = `SELECT 'conversations' AS module, thread AS id, title AS name FROM thread_roles WHERE role=?1
 UNION ALL SELECT 'tasks',id,body->>'name' FROM tasks WHERE archived=0 AND body->>'roleId'=?1
 UNION ALL SELECT 'todos',id,coalesce(nullif(substr(body->>'title',1,32),''),'未命名') FROM todos WHERE body->>'roleId'=?1
 UNION ALL SELECT 'drafts','initial','新会话草稿' FROM session_recovery WHERE body->>'$.initial.role.id'=?1
 UNION ALL SELECT 'drafts',coalesce(p.value->>'threadId',cast(p.key AS TEXT)),coalesce(p.value->>'title','会话草稿') FROM session_recovery s,json_each(s.body,'$.panes') p
 WHERE p.value->>'$.role.id'=?1 OR EXISTS(SELECT 1 FROM json_each(p.value,'$.queue') q WHERE q.value->>'$.role.id'=?1)`

type roleUse struct {
	Module string `json:"module"`
	ID     string `json:"id"`
	Name   string `json:"name"`
}

func (b *Board) RoleUsages(id, revision string) ([]roleUse, error) {
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := loadRole(tx, id, revision); err != nil {
		return nil, err
	}
	rows, err := tx.Query(roleUseQuery, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []roleUse{}
	for rows.Next() {
		var u roleUse
		if err := rows.Scan(&u.Module, &u.ID, &u.Name); err != nil {
			return nil, err
		}
		result = append(result, u)
	}
	return result, rows.Err()
}

func (b *Board) DeleteRole(id, revision string) error {
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		var names string
		if err := tx.QueryRow(`SELECT coalesce(group_concat(DISTINCT CASE module WHEN 'tasks' THEN '任务 · ' WHEN 'todos' THEN '待办 · ' ELSE '' END || name),'') FROM (`+roleUseQuery+`)`, id).Scan(&names); err != nil {
			return err
		}
		if names != "" {
			return fmt.Errorf("请先解除角色绑定，或改用归档 · %s", names)
		}
		return changed(tx.Exec("DELETE FROM roles WHERE id=? AND revision=?", id, revision))
	})
}

func (b *Board) BindThreadRole(thread, id, title string) error {
	if !referenceID.MatchString(thread) {
		return errors.New("无效的会话")
	}
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		if id == "" {
			_, err := tx.Exec("DELETE FROM thread_roles WHERE thread=?", thread)
			return err
		}
		if title == "" {
			title = thread
		}
		_, err := tx.Exec("INSERT OR REPLACE INTO thread_roles VALUES(?,?,?)", thread, id, title)
		return err
	})
}
