package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode/utf16"
)

type roleTurnRequest struct {
	ID       string           `json:"id"`
	Revision string           `json:"revision"`
	Refs     []string         `json:"refs"`
	Values   paramValues      `json:"values"`
	Stamp    string           `json:"stamp"`
	TaskRun  string           `json:"taskRun,omitempty"`
	Task     *roleTaskPreview `json:"task,omitempty"`
	Read     string           `json:"read,omitempty"`
}

type roleEntry struct {
	Key     string `json:"key"`
	Name    string `json:"name"`
	Summary string `json:"summary"`
}
type roleDocuments map[string]struct{ Name, Text string }
type roleTurn struct {
	Stamp        string              `json:"stamp"`
	Text         string              `json:"text"`
	Fields       []parameter         `json:"fields"`
	Demand       []roleEntry         `json:"demand"`
	Instructions string              `json:"instructions,omitempty"`
	Body         string              `json:"body,omitempty"`
	Tools        map[string][]string `json:"tools"`
	Sources      []string            `json:"sources"`
	Versions     map[string]string   `json:"versions"`
	Problem      string              `json:"problem,omitempty"`
	documents    roleDocuments
}

func (b *Board) PreviewRoleTurn(req roleTurnRequest) (roleTurn, error) {
	return b.roleTurn(req, false)
}

func (b *Board) roleTurn(req roleTurnRequest, sending bool) (out roleTurn, err error) {
	s, err := b.library()
	if err != nil {
		return out, err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	if req.TaskRun != "" {
		if !sending {
			return out, errConflict
		}
		return dispatchTaskRole(tx, req)
	}
	r, err := loadRole(tx, req.ID, req.Revision)
	if err != nil {
		return out, err
	}
	if req.Task != nil {
		if sending {
			return out, errConflict
		}
		return previewTaskRole(tx, req, r)
	}
	inputs, err := r.bind(tx, req.Values, slices.Clone(req.Refs), sending)
	if err != nil {
		return out, err
	}
	if err = tx.Rollback(); err != nil {
		return out, err
	}
	return renderRoleTurn(req, r, inputs, sending)
}

func renderRoleTurn(req roleTurnRequest, r role, inputs bindings, sending bool) (out roleTurn, err error) {
	task := req.Task != nil || req.TaskRun != ""
	attachmentName := "消息附件"
	scope := r
	if task {
		attachmentName = "任务附件"
		// Direct task references participate in the same tool union as role
		// members. A dependency already granted by a skill stays restricted.
		scope.Groups = append([]roleGroup{{Name: attachmentName, Mode: "always", Members: req.Refs}}, r.Groups...)
	}
	plan, err := planRolePackage(scope, inputs)
	if err != nil {
		return out, err
	}
	out.Tools = plan.tools
	for id, tools := range out.Tools {
		if tools == nil {
			out.Tools[id] = []string{}
		}
	}
	out.Sources = plan.notes
	out.Fields = inputs.fields()
	if req.Task != nil {
		out.Instructions, err = inputs.render(req.Task.Text)
		if err != nil {
			return out, err
		}
		for i, field := range out.Fields {
			for _, p := range req.Task.Params {
				if p.Name == field.Name {
					p.Value = field.Value
					p.Required = p.Required || field.Required
					out.Fields[i] = p
				}
			}
		}
	}
	out.Versions = map[string]string{}
	for _, item := range inputs.entries {
		if item.Skill != nil {
			if err = checkSkill(item); err != nil {
				return out, fmt.Errorf("技能 %s · %w", item.Name, err)
			}
		}
		out.Versions[item.ID] = item.Revision
	}
	// Values include dynamic defaults. A preview cannot be silently reused after a
	// dependency edit, a different attachment order, or a midnight date rollover.
	data, _ := json.Marshal([]any{r.Revision, req.Refs, out.Versions, inputs.values})
	out.Stamp = fmt.Sprintf("%x", sha256.Sum256(data))
	if (sending || req.Read != "") && req.Stamp != out.Stamp {
		return out, errors.New("角色、参数或资料已更新，请重新预览")
	}
	var description strings.Builder
	for _, part := range r.Description {
		switch {
		case part.ResourceID != "":
			description.WriteString(plan.items[part.ResourceID].Name)
		case part.GroupID != "":
			description.WriteString(plan.groups[part.GroupID])
		default:
			value, err := inputs.render(part.Text)
			if err != nil {
				return out, err
			}
			description.WriteString(value)
		}
	}
	if strings.TrimSpace(description.String()) == "" && (sending || len(out.Fields) == 0) {
		return out, errors.New("请先填写角色描述")
	}
	// Walk direct roots before demand roots, even when a demand group appears
	// first. A repeated dependency then always inherits the strongest delivery.
	groups := append([]roleGroup{{Name: attachmentName, Mode: "always", Members: req.Refs}}, r.Groups...)
	out.Demand = []roleEntry{}
	out.documents = roleDocuments{}
	sections := []string{"## 角色描述\n" + description.String()}
	sizes := map[string]int{"角色描述": len(utf16.Encode([]rune(sections[0])))}
	seen := map[string]bool{}
	prefix := ""
	if sending {
		prefix = rand.Text() + "-"
	}
	var index []string
	var visit func(string, roleGroup) error
	visit = func(id string, group roleGroup) error {
		item := plan.items[id]
		if seen[id] || item.MCP != nil {
			return nil
		}
		seen[id] = true
		name := group.Name + " / " + item.Name
		body, err := roleDocument(inputs, item)
		if err != nil {
			return fmt.Errorf("%s · %w", name, err)
		}
		if group.Mode == "always" {
			section := "### " + name + "\n" + body
			sections = append(sections, section)
			sizes[group.Name] += len(utf16.Encode([]rune(section))) + 2
		} else {
			summary := item.Tags
			if item.Skill != nil {
				summary = item.Skill.Description
			}
			if summary == "" {
				summary = fmt.Sprintf("资料 · %d 字符", len(utf16.Encode([]rune(body))))
			}
			if chars := []rune(summary); len(chars) > 64 {
				summary = string(chars[:64]) + "…"
			}
			key := fmt.Sprintf("%sR%d", prefix, len(index)+1)
			out.Demand = append(out.Demand, roleEntry{key, name, summary})
			out.documents[key] = struct{ Name, Text string }{name, body}
			index = append(index, key+" · "+name+" · "+summary)
		}
		for _, dep := range plan.dependencies(item) {
			if err := visit(dep, group); err != nil {
				return err
			}
		}
		return nil
	}
	for _, mode := range []string{"always", "demand"} {
		for _, g := range groups {
			if g.Mode == mode {
				for _, id := range g.Members {
					if err := visit(id, g); err != nil {
						return out, err
					}
				}
			}
		}
	}
	if len(index) > 0 {
		sections = append(sections, "## 按需资料\n仅在本轮使用 codepaw_refs 的 read_role_resource，传入条目键 key 读取正文。\n"+strings.Join(index, "\n"))
	}
	// Keep the original task first. The existing history reader presents this
	// block as a distinct attachment, independent of future role/library edits.
	label, _ := json.Marshal("角色 · " + r.Name + " · " + r.Revision[:min(8, len(r.Revision))])
	out.Text = "[文本附件 " + string(label) + "]\n" + strings.Join(sections, "\n\n") + "\n[/文本附件]"
	chars := len(utf16.Encode([]rune(out.Text)))
	if !sending {
		chars += len(index) * (len(rand.Text()) + 1)
	}
	if task {
		if taskRoleSize(out, sending)+len(out.Instructions) > 512<<10 {
			out.Problem = "任务上下文过长，请精简资源"
		}
	} else if chars > 128000 {
		largest, n := "按需索引", 0
		for name, size := range sizes {
			if size > n {
				largest, n = name, size
			}
		}
		out.Problem = fmt.Sprintf("角色和消息资源共 %d 字符，超过 128,000。%s 占 %d 字符，请返回编辑改为按需读取或移除本次附件", chars, largest, n)
		if sending {
			return out, errors.New(out.Problem)
		}
	}
	if req.Read != "" {
		doc, ok := out.documents[req.Read]
		if !ok {
			return out, errors.New("没有此按需资料")
		}
		out.Body = doc.Text
	}
	return out, nil
}

func roleDocument(b bindings, item resource) (string, error) {
	if item.Skill != nil {
		return strings.Join([]string{"本次指定的技能 · " + item.Name, item.Skill.Description, "请遵循以下技能指令。相对路径以技能目录为准，按需读取附属文件，保留当前工作目录和权限。", "技能目录 · " + item.Skill.Dir, item.Text}, "\n"), nil
	}
	var lines []string
	if item.Environment != "" {
		lines = append(lines, "环境 · "+item.Environment)
	}
	for _, f := range item.Fields {
		if strings.TrimSpace(f.Name) != "" {
			lines = append(lines, f.Name+" = "+f.Value)
		}
	}
	return b.render(strings.Join(append(lines, item.Text), "\n"))
}

// The WebView sends IDs and values, never a grant. Only the freshly resolved
// contents and fresh entry keys are used to start the real turn.
func (b *Board) prepareRoleTurn(params object) error {
	raw, ok := params["codePawRole"]
	delete(params, "codePawRole")
	if !ok {
		return nil
	}
	var req roleTurnRequest
	data, err := json.Marshal(raw)
	if err != nil || json.Unmarshal(data, &req) != nil || req.ID == "" || req.Read != "" {
		return errors.New("请重新选择角色")
	}
	plan, err := b.roleTurn(req, true)
	if err != nil {
		return err
	}
	input, ok := params["input"].([]any)
	if !ok {
		return errors.New("无效的消息")
	}
	var first object
	if len(input) > 0 {
		first, _ = input[0].(object)
	}
	if first["type"] == "text" {
		text, _ := first["text"].(string)
		first["text"] = text + "\n\n" + plan.Text
	} else {
		params["input"] = append([]any{object{"type": "text", "text": plan.Text}}, input...)
	}
	params["codePawRole"] = plan.documents
	return nil
}
