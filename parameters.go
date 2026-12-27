package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

type parameter struct {
	Name     string   `json:"name"`
	Kind     string   `json:"kind"`
	Required bool     `json:"required"`
	Value    string   `json:"value"`
	Preset   string   `json:"preset,omitempty"`
	Min      *float64 `json:"min,omitempty"`
	Max      *float64 `json:"max,omitempty"`
	Options  []string `json:"options,omitempty"`
}

type paramValues map[string]string

var paramToken = regexp.MustCompile(`\{\{([^{}\r\n]{1,60})\}\}`)

func (p parameter) initial(at time.Time) (string, error) {
	if p.Preset == "" {
		return p.Value, nil
	}
	if p.Kind != "date" && p.Kind != "range" {
		return "", errors.New("仅日期支持动态默认值")
	}
	start, end := at, at
	switch p.Preset {
	case "today":
	case "yesterday":
		start = at.AddDate(0, 0, -1)
		end = start
	case "tomorrow":
		start = at.AddDate(0, 0, 1)
		end = start
	case "week", "lastWeek":
		start = at.AddDate(0, 0, -(int(at.Weekday())+6)%7)
		if p.Preset == "lastWeek" {
			end = start.AddDate(0, 0, -1)
			start = start.AddDate(0, 0, -7)
		}
	case "month", "lastMonth":
		start = at.AddDate(0, 0, 1-at.Day())
		if p.Preset == "lastMonth" {
			end = start.AddDate(0, 0, -1)
			start = start.AddDate(0, -1, 0)
		}
	case "7d":
		start = at.AddDate(0, 0, -6)
	case "30d":
		start = at.AddDate(0, 0, -29)
	default:
		return "", errors.New("未知的日期默认值")
	}
	if p.Kind == "date" {
		if p.Preset != "today" && p.Preset != "yesterday" && p.Preset != "tomorrow" {
			return "", errors.New("单日参数不能使用日期范围")
		}
		return start.Format(time.DateOnly), nil
	}
	return start.Format(time.DateOnly) + " 至 " + end.Format(time.DateOnly), nil
}

func (p parameter) display(v string, required bool) (string, error) {
	if len(v) > 64000 {
		return "", errors.New("输入过长")
	}
	if strings.TrimSpace(v) == "" {
		if p.Required && required {
			return "", errors.New("请填写必填参数或设置默认值")
		}
		return "", nil
	}
	switch p.Kind {
	case "number":
		n, err := strconv.ParseFloat(v, 64)
		if err != nil || math.IsInf(n, 0) || math.IsNaN(n) || p.Min != nil && n < *p.Min || p.Max != nil && n > *p.Max {
			return "", errors.New("数值无效或超出范围")
		}
	case "single":
		if !slices.Contains(p.Options, v) {
			return "", errors.New("选项已失效")
		}
	case "multi":
		var values []string
		if json.Unmarshal([]byte(v), &values) != nil || len(values) == 0 {
			return "", errors.New("请选择有效选项")
		}
		for _, val := range values {
			if !slices.Contains(p.Options, val) {
				return "", errors.New("选项已失效")
			}
		}
		return strings.Join(values, "、"), nil
	case "date", "range":
		a, b, found := strings.Cut(v, " 至 ")
		if (p.Kind == "range") != found {
			return "", errors.New("日期格式不正确")
		}
		if _, err := time.Parse(time.DateOnly, a); err != nil {
			return "", errors.New("无效日期")
		}
		if found {
			if _, err := time.Parse(time.DateOnly, b); err != nil || a > b {
				return "", errors.New("结束日期不能早于开始日期")
			}
		}
	}
	return v, nil
}

func checkParameters(params []parameter) error {
	names := map[string]bool{}
	for _, p := range params {
		if p.Name == "" || p.Name != strings.TrimSpace(p.Name) || len([]rune(p.Name)) > 60 || strings.ContainsAny(p.Name, "{}\r\n") || names[p.Name] || p.Name == "__proto__" || p.Name == "constructor" || p.Name == "prototype" {
			return fmt.Errorf("参数名称重复或无效 · %s", p.Name)
		}
		names[p.Name] = true
		switch p.Kind {
		case "text", "multiline", "date", "range", "resource":
		case "number":
			if p.Min != nil && p.Max != nil && *p.Min > *p.Max {
				return fmt.Errorf("%s · 数值上下限不正确", p.Name)
			}
		case "single", "multi":
			if len(p.Options) == 0 {
				return fmt.Errorf("%s · 请添加选项", p.Name)
			}
			seen := map[string]bool{}
			for _, o := range p.Options {
				if strings.TrimSpace(o) == "" || seen[o] {
					return fmt.Errorf("%s · 选项无效或重复", p.Name)
				}
				seen[o] = true
			}
		default:
			return fmt.Errorf("未知参数类型 · %s", p.Kind)
		}
		v, err := p.initial(time.Now())
		if err == nil {
			_, err = p.display(v, false)
		}
		if err != nil {
			return fmt.Errorf("%s · %w", p.Name, err)
		}
	}
	return nil
}

func withDefaults(ids []string, params []parameter) []string {
	out := slices.Clone(ids)
	for _, p := range params {
		if p.Kind == "resource" && p.Value != "" && !slices.Contains(out, p.Value) {
			out = append(out, p.Value)
		}
	}
	return out
}

type bindings struct {
	values, labels paramValues
	extra          []resource
	entries        []resource
}

// Resolve the graph in parent-first order. A single value is checked against
// every definition with that name. Dynamic data may never mount new tools.
func bindParameters(q queryOne, t taskDefinition, provided paramValues, at time.Time, required bool, inline ...string) (bindings, error) {
	b := bindings{values: paramValues{}, labels: paramValues{}}
	if t.RoleID != "" {
		r, err := workRole(q, t.RoleID)
		if err != nil {
			return b, err
		}
		t.Refs = roleRoots(t.Refs, r)
		for _, part := range r.Description {
			if part.Text != "" {
				inline = append(inline, part.Text)
			}
		}
	}
	kinds := map[string]string{}
	all := map[string]resource{}
	order := []resource{}
	visiting := map[string]bool{}
	var visit func(string, bool) error
	visit = func(id string, extra bool) error {
		if visiting[id] {
			return errors.New("参数引用产生循环")
		}
		if _, ok := all[id]; ok {
			if extra && (all[id].Skill != nil || all[id].MCP != nil) {
				return errors.New("资源参数只能选择普通资料")
			}
			return nil
		}
		var raw string
		var r resource
		if q.QueryRow("SELECT body FROM resources WHERE id=?", id).Scan(&raw) != nil || json.Unmarshal([]byte(raw), &r) != nil || r.Kind == "分组" {
			return errors.New("参数引用的资源已失效")
		}
		if extra && (r.Skill != nil || r.MCP != nil) {
			return errors.New("资源参数只能选择普通资料，技能和 MCP 请显式引用")
		}
		all[id] = r
		order = append(order, r)
		if extra {
			b.extra = append(b.extra, r)
		}
		visiting[id] = true
		for _, sub := range r.Refs {
			if err := visit(sub, extra); err != nil {
				return err
			}
		}
		delete(visiting, id)
		return nil
	}
	for _, id := range t.Refs {
		if err := visit(id, false); err != nil {
			return b, err
		}
	}
	apply := func(params []parameter) error {
		for _, p := range params {
			v, ok := b.values[p.Name]
			if !ok {
				v, ok = provided[p.Name]
				if !ok {
					var err error
					v, err = p.initial(at)
					if err != nil {
						return err
					}
				}
				kinds[p.Name] = p.Kind
				b.values[p.Name] = v
			}
			if kinds[p.Name] != p.Kind {
				return fmt.Errorf("同名参数类型不一致 · %s", p.Name)
			}
			label, err := p.display(v, required)
			if err != nil {
				return fmt.Errorf("%s · %w", p.Name, err)
			}
			if p.Kind == "resource" && v != "" {
				if err := visit(v, true); err != nil {
					return err
				}
				item := all[v]
				if item.Skill != nil || item.MCP != nil {
					return errors.New("请选择普通资源")
				}
				label = item.Name
			}
			b.labels[p.Name] = label
		}
		return nil
	}
	if err := apply(t.Params); err != nil {
		return b, err
	}
	for i := 0; i < len(order); i++ {
		if err := apply(order[i].Params); err != nil {
			return b, err
		}
	}
	// Inline descriptions can reuse a typed parameter from a member. Infer
	// text only for placeholders that are still unbound after the full walk.
	for _, text := range inline {
		for _, match := range paramToken.FindAllStringSubmatch(text, -1) {
			name := strings.TrimSpace(match[1])
			if _, ok := kinds[name]; ok {
				continue
			}
			fields := []parameter{{Name: name, Kind: "text"}}
			if err := checkParameters(fields); err != nil {
				return b, err
			}
			if err := apply(fields); err != nil {
				return b, err
			}
		}
	}
	for name := range provided {
		if _, ok := kinds[name]; !ok {
			return b, fmt.Errorf("参数已变化，请重新填写 · %s", name)
		}
	}
	// Include value edges when detecting cycles involving nested resources.
	checked := map[string]bool{}
	var check func(string) error
	check = func(id string) error {
		if visiting[id] {
			return errors.New("参数引用产生循环 · " + all[id].Name)
		}
		if checked[id] {
			return nil
		}
		visiting[id] = true
		r := all[id]
		for _, sub := range r.Refs {
			if err := check(sub); err != nil {
				return err
			}
		}
		for _, p := range r.Params {
			if v := b.values[p.Name]; p.Kind == "resource" && v != "" {
				if err := check(v); err != nil {
					return err
				}
			}
		}
		delete(visiting, id)
		checked[id] = true
		return nil
	}
	for id := range all {
		if err := check(id); err != nil {
			return b, err
		}
	}
	b.entries = order
	return b, nil
}

// Substitute once, so a user-supplied value can never introduce another token.
func (b bindings) render(text string) (string, error) {
	if len(b.values) == 0 {
		return text, nil
	}
	var result strings.Builder
	n := 0
	for _, m := range paramToken.FindAllStringSubmatchIndex(text, -1) {
		v, ok := b.labels[strings.TrimSpace(text[m[2]:m[3]])]
		if !ok {
			continue
		}
		result.WriteString(text[n:m[0]])
		result.WriteString(v)
		if result.Len() > 512<<10 {
			return "", errors.New("替换后内容过长")
		}
		n = m[1]
	}
	result.WriteString(text[n:])
	return result.String(), nil
}
