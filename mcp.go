package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/pelletier/go-toml/v2"
)

// Imported servers are links to Codex's own configuration. In particular,
// env values, HTTP headers and OAuth settings never enter workspace snapshots.
type mcpSpec struct {
	Source    string   `json:"source,omitempty"`
	Transport string   `json:"transport"`
	Global    bool     `json:"global"`
	Command   string   `json:"command,omitempty"`
	Args      []string `json:"args,omitempty"`
	Cwd       string   `json:"cwd,omitempty"`
	EnvVars   []string `json:"envVars,omitempty"`
	URL       string   `json:"url,omitempty"`
	TokenEnv  string   `json:"tokenEnv,omitempty"`
	Tools     []string `json:"tools,omitempty"`
	Allowed   []string `json:"allowed,omitempty"`
	Locked    bool     `json:"locked,omitempty"`
	Protected string   `json:"protected,omitempty"`
}
type mcpSource struct {
	Name      string `json:"name"`
	Transport string `json:"transport"`
	Enabled   bool   `json:"enabled"`
}
type mcpCatalog map[string]map[string]any

var mcpKey = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
var mcpEnv = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

func codexMCP() (mcpCatalog, error) {
	data, err := os.ReadFile(filepath.Join(codexHome(), "config.toml"))
	if os.IsNotExist(err) {
		return mcpCatalog{}, nil
	}
	if err != nil {
		return nil, errors.New("无法读取 Codex 的 config.toml")
	}
	var cfg struct {
		Servers mcpCatalog `toml:"mcp_servers"`
	}
	if err = toml.Unmarshal(data, &cfg); err != nil {
		return nil, errors.New("无法解析 Codex 的 config.toml，请检查配置格式")
	}
	return cfg.Servers, nil
}
func transportOf(def map[string]any) string {
	if cmd, ok := def["command"].(string); ok && cmd != "" {
		return "stdio"
	}
	if endpoint, ok := def["url"].(string); ok && endpoint != "" {
		return "http"
	}
	return ""
}
func (b *Board) ListMCPImports() ([]mcpSource, error) {
	servers, err := codexMCP()
	if err != nil {
		return nil, err
	}
	out := []mcpSource{}
	for _, name := range slices.Sorted(maps.Keys(servers)) {
		def := servers[name]
		if !mcpKey.MatchString(name) || name == "codepaw_refs" || name == "codepaw_app" || transportOf(def) == "" {
			continue
		}
		out = append(out, mcpSource{name, transportOf(def), def["enabled"] != false})
	}
	return out, nil
}
func (b *Board) ImportMCP(names []string, parent string) (string, error) {
	servers, err := codexMCP()
	if err != nil {
		return "", err
	}
	items := make([]resource, 0, len(names))
	for _, name := range names {
		if transportOf(servers[name]) == "" || !mcpKey.MatchString(name) || name == "codepaw_refs" || name == "codepaw_app" {
			return "", errors.New("全局配置已变化，请重新选择")
		}
		items = append(items, newMCPResource(name, &mcpSpec{Source: name, Transport: transportOf(servers[name])}))
	}
	return b.insertMCPResources(items, parent)
}

func newMCPResource(name string, m *mcpSpec) resource {
	return resource{ID: uuid.NewString(), Revision: uuid.NewString(), Kind: "MCP", Name: name,
		Fields: []resourceField{}, Refs: []string{}, MCP: m}
}

func (b *Board) insertMCPResources(items []resource, parent string) (string, error) {
	if len(items) == 0 {
		return "", errors.New("请选择服务")
	}
	s, err := b.library()
	if err != nil {
		return "", err
	}
	err = s.write(func(tx *sql.Tx) error {
		if parent != "" {
			var kind string
			if tx.QueryRow("SELECT body->>'kind' FROM resources WHERE id=?", parent).Scan(&kind) != nil || kind != "分组" {
				return errConflict
			}
		}
		for _, r := range items {
			r.Parent = parent
			if r.MCP.Source != "" {
				if err := uniqueMCPSource(tx, r); err != nil {
					return err
				}
			} else {
				var exists bool
				if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM resources WHERE body->>'kind'='MCP' AND body->>'name'=? COLLATE NOCASE)", r.Name).Scan(&exists); err != nil {
					return err
				}
				if exists {
					return fmt.Errorf("已存在同名 MCP 服务 %s，请改名后导入", r.Name)
				}
			}
			data, err := json.Marshal(r)
			if err != nil {
				return err
			}
			if _, err = tx.Exec("INSERT INTO resources VALUES(?,?,NULLIF(?,''),?)", r.ID, r.Revision, r.Parent, string(data)); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	return items[0].ID, nil
}
func uniqueMCPSource(tx *sql.Tx, r resource) error {
	var exists bool
	if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM resources WHERE id<>? AND body->>'$.mcp.source'=?)", r.ID, r.MCP.Source).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return fmt.Errorf("%s 已导入", r.MCP.Source)
	}
	return nil
}
func validateMCPResource(tx *sql.Tx, r *resource, old resource) error {
	if len(r.MCPTools) > 0 {
		for id, tools := range r.MCPTools {
			if r.Kind != "Skill" || !slices.Contains(r.Refs, id) {
				return errors.New("技能依赖已失效")
			}
			var data string
			var dep resource
			if tx.QueryRow("SELECT body FROM resources WHERE id=?", id).Scan(&data) != nil || json.Unmarshal([]byte(data), &dep) != nil || dep.MCP == nil {
				return errConflict
			}
			if _, err := dep.MCP.selection(tools); err != nil {
				return err
			}
		}
	}
	m := r.MCP
	if r.Kind != "MCP" {
		if m != nil {
			return errors.New("MCP 配置仅限 MCP 服务")
		}
		return nil
	}
	if m == nil || len(r.Refs) > 0 || len(r.Fields) > 0 || r.Environment != "" {
		return errors.New("MCP 配置无效")
	}
	if id, err := uuid.Parse(r.ID); err != nil || id.String() != r.ID {
		return errors.New("MCP ID 无效")
	}
	if old.MCP != nil && old.MCP.Locked {
		// Never accept new connection data from a metadata edit.
		m = &mcpSpec{Transport: old.MCP.Transport, Protected: old.MCP.Protected, Locked: true,
			Global: m.Global, Tools: m.Tools, Allowed: m.Allowed}
		r.MCP = m
	} else if m.Locked || m.Protected != "" {
		return errors.New("请通过 JSON 导入加密配置")
	} else if m.Source != "" {
		if old.MCP == nil || m.Source != old.MCP.Source {
			return errors.New("请通过导入功能关联全局 MCP")
		}
		m.Command, m.URL, m.Cwd, m.TokenEnv = "", "", "", ""
		m.Args, m.EnvVars = nil, nil
		m.Transport = old.MCP.Transport
	} else if err := validateMCPConnection(m); err != nil {
		return err
	}
	return validateMCPTools(m)
}

func validateMCPConnection(m *mcpSpec) error {
	switch m.Transport {
	case "stdio":
		m.Command = strings.TrimSpace(m.Command)
		if m.Command == "" || strings.ContainsAny(m.Command, "\r\n\x00") {
			return errors.New("请填写可执行文件或命令")
		}
		if m.Cwd != "" && !filepath.IsAbs(m.Cwd) {
			return errors.New("工作目录需要绝对路径")
		}
		for _, key := range m.EnvVars {
			if !mcpEnv.MatchString(key) {
				return errors.New("请填写环境变量名，不要填写变量值")
			}
		}
		m.URL, m.TokenEnv = "", ""
	case "http":
		m.URL = strings.TrimSpace(m.URL)
		u, err := url.Parse(m.URL)
		if err != nil || u.Hostname() == "" || (u.Scheme != "https" && u.Scheme != "http") || u.User != nil || u.Fragment != "" {
			return errors.New("请填写有效的 HTTP 或 HTTPS 地址，不要包含账号密码")
		}
		if m.TokenEnv != "" && !mcpEnv.MatchString(m.TokenEnv) {
			return errors.New("请填写令牌所在的环境变量名")
		}
		m.Command, m.Cwd = "", ""
		m.Args, m.EnvVars = nil, nil
	default:
		return errors.New("请选择 MCP 连接方式")
	}
	return nil
}
func validateMCPTools(m *mcpSpec) error {
	for _, name := range m.Tools {
		if strings.TrimSpace(name) == "" || len(name) > 512 || strings.ContainsAny(name, "\r\n\x00") {
			return errors.New("工具名称无效")
		}
	}
	for _, name := range m.Allowed {
		if !slices.Contains(m.Tools, name) {
			return errors.New("工具清单已变化，请重新选择")
		}
	}
	return nil
}
func (m *mcpSpec) selection(requested []string) ([]string, error) {
	if len(requested) == 0 {
		return m.Allowed, nil
	}
	for _, name := range requested {
		if !slices.Contains(m.Tools, name) || (len(m.Allowed) > 0 && !slices.Contains(m.Allowed, name)) {
			return nil, fmt.Errorf("工具 %s 已不可用，请重新选择", name)
		}
	}
	return requested, nil
}
func mcpName(r resource) string {
	if r.MCP.Source != "" {
		return r.MCP.Source
	}
	return "cp_" + strings.ReplaceAll(r.ID, "-", "")
}
func (m *mcpSpec) definition() object {
	if m.Transport == "http" {
		d := object{"url": m.URL}
		if m.TokenEnv != "" {
			d["bearer_token_env_var"] = m.TokenEnv
		}
		return d
	}
	d := object{"command": m.Command}
	if len(m.Args) > 0 {
		d["args"] = m.Args
	}
	if m.Cwd != "" {
		d["cwd"] = m.Cwd
	}
	if len(m.EnvVars) > 0 {
		d["env_vars"] = m.EnvVars
	}
	return d
}
func mcpSignature(r resource) (string, error) {
	if r.MCP == nil {
		return "", errors.New("MCP 已失效")
	}
	var def object
	if r.MCP.Source != "" {
		servers, err := codexMCP()
		if err != nil {
			return "", err
		}
		def = servers[r.MCP.Source]
		if transportOf(def) == "" {
			return "", errors.New("找不到关联的全局 MCP 配置")
		}
		delete(def, "enabled")
	} else if r.MCP.Locked {
		def = object{"protected": r.MCP.Protected}
	} else {
		def = r.MCP.definition()
	}
	data, err := json.Marshal([]any{def, r.MCP.Source, r.MCP.Allowed})
	return digest(data), err
}

// User tool selections can narrow an imported server's policy, never widen it.
func configureMCP(config object, r resource, servers mcpCatalog, on bool, requested []string, probe bool) error {
	m := r.MCP
	name := mcpName(r)
	key := "mcp_servers." + name
	if name == "codepaw_refs" || name == "codepaw_app" || !mcpKey.MatchString(name) {
		return errors.New("无效的 MCP 服务标识")
	}
	if !on {
		if m.Source != "" && servers[name] != nil {
			config[key+".enabled"] = false
		}
		return nil
	}
	tools, err := m.selection(requested)
	if err != nil {
		return err
	}
	if probe {
		tools = nil
	}
	if m.Source == "" {
		if servers[name] != nil {
			return errors.New("MCP 标识与全局配置冲突")
		}
		def := m.definition()
		if m.Locked {
			def, err = openMCPConnection(r)
			if err != nil {
				return err
			}
		}
		if len(tools) > 0 {
			def["enabled_tools"] = tools
		}
		def["required"] = true
		config[key] = def
		return nil
	}
	original := servers[name]
	if transportOf(original) == "" {
		return fmt.Errorf("未找到全局 MCP %s，请检查 config.toml", name)
	}
	config[key+".enabled"] = true
	config[key+".required"] = true
	if len(tools) > 0 {
		var policy struct {
			Allowed  []string `json:"enabled_tools"`
			Disabled []string `json:"disabled_tools"`
		}
		data, err := json.Marshal(original)
		if err != nil || json.Unmarshal(data, &policy) != nil {
			return errors.New("无法读取全局 MCP 工具权限")
		}
		for _, tool := range tools {
			if (policy.Allowed != nil && !slices.Contains(policy.Allowed, tool)) || slices.Contains(policy.Disabled, tool) {
				return fmt.Errorf("Codex 配置未允许工具 %s", tool)
			}
		}
		config[key+".enabled_tools"] = tools
	}
	return nil
}
