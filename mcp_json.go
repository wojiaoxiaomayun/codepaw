package main

import (
	"encoding/json/jsontext"
	json "encoding/json/v2"
	"errors"
	"fmt"
	"maps"
	"net/url"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// Only this small summary crosses back into the preview. Never echo JSON
// decoder errors containing a value, an argument or an authorization header.
type mcpJSONPreview struct {
	Name      string `json:"name"`
	Transport string `json:"transport"`
	Target    string `json:"target,omitempty"`
	Locked    bool   `json:"locked,omitempty"`
	Problem   string `json:"problem,omitempty"`
}

type mcpJSONEntry struct {
	mcpJSONPreview
	spec        mcpSpec
	private     object
	description string
}

type mcpJSONConfig struct {
	Name          string            `json:"name"`
	Description   string            `json:"description"`
	Transport     string            `json:"transport"`
	Type          string            `json:"type"`
	Command       string            `json:"command"`
	Args          []string          `json:"args"`
	Cwd           string            `json:"cwd"`
	EnvVars       []string          `json:"envVars"`
	Env           map[string]string `json:"env"`
	URL           string            `json:"url"`
	TokenEnv      string            `json:"tokenEnv"`
	Headers       map[string]string `json:"headers"`
	EnvHeaders    map[string]string `json:"env_http_headers"`
	EnabledTools  []string          `json:"enabled_tools"`
	DisabledTools []string          `json:"disabled_tools"`
	// A JSON import never grants automatic approval or enables a service.
	Enabled     bool     `json:"enabled"`
	Disabled    bool     `json:"disabled"`
	AutoApprove []string `json:"autoApprove"`
}

var jsonMCPRef = regexp.MustCompile(`^\$\{(?:env:)?([A-Za-z_][A-Za-z_0-9]*)\}$`)
var jsonMCPSensitive = regexp.MustCompile(`(?i)(?:token|secret|password|api[_-]?key|authorization|bearer|--header)\b`)
var jsonMCPHeader = regexp.MustCompile("^[a-zA-Z0-9!#$%&'*+.^_|~-]+$")

func (entry *mcpJSONEntry) parse(raw jsontext.Value, standalone bool) error {
	var fields map[string]jsontext.Value
	if json.Unmarshal(raw, &fields) != nil || fields == nil {
		return errors.New("服务配置必须是 JSON 对象")
	}
	for alias, key := range map[string]string{"env_vars": "envVars", "bearer_token_env_var": "tokenEnv", "http_headers": "headers", "serverUrl": "url", "server_url": "url", "enabledTools": "enabled_tools", "disabledTools": "disabled_tools"} {
		if v, ok := fields[alias]; ok {
			if fields[key] != nil {
				return fmt.Errorf("重复的配置项 %s", key)
			}
			fields[key] = v
			delete(fields, alias)
		}
	}
	normalized, err := json.Marshal(fields)
	var c mcpJSONConfig
	if err != nil {
		return errors.New("无法解析服务配置")
	}
	if err := json.Unmarshal(normalized, &c, json.RejectUnknownMembers(true)); err != nil {
		var detail *json.SemanticError
		if errors.As(err, &detail) && errors.Is(err, json.ErrUnknownName) {
			return fmt.Errorf("暂不支持配置项 %s", detail.JSONPointer.LastToken())
		}
		return errors.New("字段类型有误，args 应为字符串数组，env 和 headers 应为字符串键值对")
	}
	if standalone {
		entry.Name = strings.TrimSpace(c.Name)
		if entry.Name == "" {
			entry.Name = "MCP 服务"
		}
	}
	if entry.Name == "" || strings.TrimSpace(entry.Name) != entry.Name || strings.ContainsAny(entry.Name, "\r\n\x00") {
		return errors.New("请填写有效的服务名并去掉首尾空格")
	}
	if (c.Command == "") == (c.URL == "") {
		return errors.New("请在 command 和 url 中填写一项")
	}
	transport := "stdio"
	if c.URL != "" {
		transport = "http"
	}
	for _, kind := range []string{c.Type, c.Transport} {
		switch strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(kind, "-", ""), "_", "")) {
		case "":
		case "stdio":
			if transport != "stdio" {
				return errors.New("STDIO 需要 command")
			}
		case "http", "streamablehttp":
			if transport != "http" {
				return errors.New("HTTP 需要 url")
			}
		default:
			return errors.New("仅支持 STDIO 和 Streamable HTTP 服务")
		}
	}
	entry.Transport = transport
	entry.description = c.Description
	m := &entry.spec
	*m = mcpSpec{Transport: transport, Command: c.Command, Args: c.Args, Cwd: c.Cwd, EnvVars: c.EnvVars, URL: c.URL, TokenEnv: c.TokenEnv}
	if fields["enabled_tools"] != nil && len(c.EnabledTools) == 0 {
		return errors.New("enabled_tools 不能为空，请明确指定工具范围")
	}
	m.Tools, m.Allowed = c.EnabledTools, c.EnabledTools
	if err := validateMCPTools(m); err != nil {
		return err
	}
	private := object{}
	if transport == "stdio" {
		if len(c.Headers)+len(c.EnvHeaders) > 0 || c.TokenEnv != "" {
			return errors.New("本地命令不支持 HTTP 请求头")
		}
		for k, v := range c.Env {
			if !mcpEnv.MatchString(k) || strings.ContainsRune(v, 0) {
				return errors.New("环境变量名称或值无效")
			}
			if ref := jsonMCPRef.FindStringSubmatch(v); ref != nil {
				if ref[1] != k {
					return errors.New("env 中引用的环境变量需与键同名")
				}
				if !slices.Contains(m.EnvVars, k) {
					m.EnvVars = append(m.EnvVars, k)
				}
				delete(c.Env, k)
			} else if slices.Contains(m.EnvVars, k) {
				return errors.New("env 与 envVars 设置了同一个变量")
			}
		}
		if len(c.Env) > 0 {
			private["env"] = c.Env
		}
		for _, arg := range c.Args {
			if strings.ContainsAny(arg, "\r\n\x00") {
				return errors.New("启动参数不能含有换行或空字符")
			}
		}
		if strings.ContainsAny(c.Command, " \t") {
			entry.Target = "本地命令"
		} else {
			entry.Target = filepath.Base(c.Command)
		}
	} else {
		if len(c.Args)+len(c.EnvVars)+len(c.Env) > 0 || c.Cwd != "" {
			return errors.New("HTTP 服务不支持本地命令参数或环境设置")
		}
		for k, v := range c.Headers {
			if !jsonMCPHeader.MatchString(k) || strings.ContainsAny(v, "\r\n\x00") {
				return errors.New("HTTP 请求头格式无效")
			}
			if strings.EqualFold(k, "Authorization") {
				if m.TokenEnv != "" {
					return errors.New("请只设置一种 Authorization 来源")
				}
				if len(v) > 7 && strings.EqualFold(v[:7], "Bearer ") {
					if ref := jsonMCPRef.FindStringSubmatch(v[7:]); ref != nil {
						m.TokenEnv = ref[1]
						delete(c.Headers, k)
						continue
					}
				}
			}
			if ref := jsonMCPRef.FindStringSubmatch(v); ref != nil {
				if c.EnvHeaders == nil {
					c.EnvHeaders = map[string]string{}
				}
				if _, exists := c.EnvHeaders[k]; exists {
					return errors.New("请求头来源重复")
				}
				c.EnvHeaders[k] = ref[1]
				delete(c.Headers, k)
			} else if strings.Contains(v, "${") {
				return errors.New("请求头仅支持完整的环境变量引用或 Bearer 令牌引用")
			}
		}
		for k, v := range c.EnvHeaders {
			if !jsonMCPHeader.MatchString(k) || !mcpEnv.MatchString(v) {
				return errors.New("请检查请求头和环境变量名")
			}
			if _, ok := c.Headers[k]; ok || (m.TokenEnv != "" && strings.EqualFold(k, "Authorization")) {
				return errors.New("请求头来源重复")
			}
		}
		if len(c.Headers) > 0 {
			private["http_headers"] = c.Headers
		}
		if len(c.EnvHeaders) > 0 {
			private["env_http_headers"] = c.EnvHeaders
		}
	}
	if err := validateMCPConnection(m); err != nil {
		return err
	}
	if m.URL != "" {
		u, _ := url.Parse(m.URL)
		entry.Target = u.Host
	}
	if len(c.DisabledTools) > 0 {
		for _, tool := range c.DisabledTools {
			if slices.Contains(c.EnabledTools, tool) {
				return errors.New("同一工具不能同时启用和禁用")
			}
		}
		private["disabled_tools"] = c.DisabledTools
	}
	if len(private) > 0 || strings.Contains(m.URL, "?") || jsonMCPSensitive.MatchString(strings.Join([]string{m.Command, strings.Join(m.Args, " "), m.URL}, " ")) {
		entry.Locked = true
		entry.private = private
	}
	return nil
}

func parseMCPJSON(raw string) ([]mcpJSONEntry, error) {
	if len(raw) > 1024*1024 {
		return nil, errors.New("JSON 文件不能超过 1 MB")
	}
	data := jsontext.Value(strings.TrimSpace(strings.TrimPrefix(raw, "\ufeff")))
	var root map[string]jsontext.Value
	if err := json.Unmarshal(data, &root); err != nil || root == nil {
		return nil, errors.New("请输入有效的 JSON 对象，请检查引号、逗号和重复键名")
	}
	var wrapper string
	for _, key := range []string{"mcpServers", "mcp_servers", "servers"} {
		if root[key] == nil {
			continue
		}
		if wrapper != "" {
			return nil, errors.New("请只保留一组服务列表")
		}
		wrapper = key
	}
	if wrapper != "" {
		var entries map[string]jsontext.Value
		if json.Unmarshal(root[wrapper], &entries) != nil {
			return nil, errors.New("服务列表必须是按名称分组的对象")
		}
		root = entries
	}
	standalone := wrapper == "" && (root["command"].Kind() == '"' || root["url"].Kind() == '"' || root["serverUrl"].Kind() == '"' || root["server_url"].Kind() == '"')
	if standalone {
		root = map[string]jsontext.Value{"MCP 服务": data}
	}
	if len(root) == 0 {
		return nil, errors.New("没有找到 MCP 服务")
	}
	list := make([]mcpJSONEntry, 0, len(root))
	for _, name := range slices.Sorted(maps.Keys(root)) {
		item := mcpJSONEntry{mcpJSONPreview: mcpJSONPreview{Name: name}}
		if err := item.parse(root[name], standalone); err != nil {
			item.Problem = err.Error()
		}
		list = append(list, item)
	}
	return list, nil
}

func (b *Board) PreviewMCPJSON(raw string) ([]mcpJSONPreview, error) {
	entries, err := parseMCPJSON(raw)
	if err != nil {
		return nil, err
	}
	preview := make([]mcpJSONPreview, len(entries))
	for i, item := range entries {
		preview[i] = item.mcpJSONPreview
	}
	return preview, nil
}

func (b *Board) ImportMCPJSON(raw string, names []string, parent string) (string, error) {
	entries, err := parseMCPJSON(raw)
	if err != nil {
		return "", err
	}
	lookup := make(map[string]mcpJSONEntry, len(entries))
	for _, item := range entries {
		lookup[item.Name] = item
	}
	items := make([]resource, 0, len(names))
	for _, name := range names {
		item, ok := lookup[name]
		if !ok || item.Problem != "" {
			return "", errors.New("配置已变更或无效，请重新预览")
		}
		r := newMCPResource(name, &item.spec)
		r.Text = item.description
		if item.Locked {
			def := r.MCP.definition()
			maps.Copy(def, item.private)
			if err := protectMCPConnection(&r, def); err != nil {
				return "", err
			}
		}
		items = append(items, r)
	}
	return b.insertMCPResources(items, parent)
}
