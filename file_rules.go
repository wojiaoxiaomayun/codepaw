package main

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/egoist/mygo"
)

const fileRulesKey = "codepaw.fileRules.v1"

type fileRule struct {
	Extensions []string `json:"extensions"`
	Method     string   `json:"method"`
	App        string   `json:"app,omitempty"`
	Diff       bool     `json:"diff"`
}

// The renderer and the native launcher must agree even before any settings exist.
//
//go:embed src/fileRules.json
var fileRuleConfig []byte

var filePolicy struct {
	Defaults []fileRule
	Blocked  []string
}
var extensionPattern = regexp.MustCompile("^[a-z0-9][a-z0-9_+-]{0,31}$")

func init() {
	if err := json.Unmarshal(fileRuleConfig, &filePolicy); err != nil {
		panic(err)
	}
}

func fileExtension(path string) string {
	return strings.TrimPrefix(strings.ToLower(filepath.Ext(path)), ".")
}

func externalFileType(ext string) bool {
	return extensionPattern.MatchString(ext) && !slices.Contains(filePolicy.Blocked, ext)
}

type ruleIndex map[string]fileRule

func indexRules(rules []fileRule) (ruleIndex, error) {
	if rules == nil {
		return nil, errors.New("文件打开规则无效")
	}
	index := make(ruleIndex)
	for _, rule := range rules {
		switch rule.Method {
		case "browser", "system", "preview":
			if rule.App != "" {
				return nil, errors.New("打开方式与指定应用不匹配")
			}
		case "app":
			if !filepath.IsAbs(rule.App) || !strings.EqualFold(filepath.Ext(rule.App), ".exe") {
				return nil, errors.New("请选择应用程序")
			}
		default:
			return nil, errors.New("未知的打开方式")
		}
		if len(rule.Extensions) == 0 {
			return nil, errors.New("请填写扩展名")
		}
		for _, ext := range rule.Extensions {
			if !extensionPattern.MatchString(ext) || (rule.Method != "preview" && !externalFileType(ext)) {
				return nil, errors.New("不能为此扩展名配置外部打开方式")
			}
			if _, exists := index[ext]; exists {
				return nil, errors.New("扩展名重复 · ." + ext)
			}
			index[ext] = rule
		}
	}
	return index, nil
}

func readRules(raw string) (ruleIndex, error) {
	if raw == "" {
		return indexRules(filePolicy.Defaults)
	}
	var rules []fileRule
	if err := json.Unmarshal([]byte(raw), &rules); err != nil {
		return nil, err
	}
	return indexRules(rules)
}

func (b *Board) fileRules() (ruleIndex, error) {
	s, err := b.library()
	if err != nil {
		return nil, err
	}
	var raw string
	if err := s.db.QueryRow("SELECT value FROM state WHERE key=?", fileRulesKey).Scan(&raw); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	return readRules(raw)
}

// Keep executable paths out of the generic profile API. A new application
// can only come from a native file picker, never from a message or file name.
func (b *Board) PickFileApplication(ctx context.Context) (string, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent: mygo.CallerWindow(ctx), Title: "选择打开文件的应用",
		Filters: []mygo.FileFilter{{Name: "应用程序", Extensions: []string{"exe"}}},
	})
	if err != nil || len(paths) == 0 {
		return "", err
	}
	path := filepath.Clean(paths[0])
	if err := validateFileApp(path); err != nil {
		return "", err
	}
	b.fileApps.Store(path, true)
	return path, nil
}

func validateFileApp(path string) error {
	if !filepath.IsAbs(path) || strings.HasPrefix(filepath.ToSlash(path), "//") || !strings.EqualFold(filepath.Ext(path), ".exe") {
		return errors.New("请选择本机的 EXE 应用程序")
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return errors.New("找不到指定应用，请重新选择")
	}
	return nil
}

func (b *Board) SaveFileRules(rules []fileRule, previous string) error {
	if _, err := indexRules(rules); err != nil {
		return err
	}
	existing, err := readRules(previous)
	if err != nil {
		return err
	}
	allowed := map[string]bool{}
	for _, rule := range existing {
		allowed[rule.App] = true
	}
	for _, rule := range rules {
		if rule.Method == "app" && !allowed[rule.App] {
			if _, ok := b.fileApps.Load(rule.App); !ok {
				return errors.New("请通过文件选择器指定应用")
			}
			if err := validateFileApp(rule.App); err != nil {
				return err
			}
		}
	}
	data, err := json.Marshal(rules)
	if err != nil {
		return err
	}
	s, err := b.library()
	if err != nil {
		return err
	}
	return s.write(func(tx *sql.Tx) error {
		if previous == "" {
			return changed(tx.Exec("INSERT INTO state VALUES(?,?) ON CONFLICT DO NOTHING", fileRulesKey, string(data)))
		}
		return changed(tx.Exec("UPDATE state SET value=? WHERE key=? AND value=?", string(data), fileRulesKey, previous))
	})
}

func launchDocument(path string, rule fileRule) error {
	if !externalFileType(fileExtension(path)) {
		return errors.New("此文件类型不支持外部打开")
	}
	switch rule.Method {
	case "browser":
		return openHTML(documentURL(path))
	case "system":
		if err := mygo.Shell.OpenPath(path); err != nil {
			return errors.New("请检查系统是否已设置默认应用")
		}
		return nil
	case "app":
		if err := validateFileApp(rule.App); err != nil {
			return err
		}
		cmd := exec.Command(rule.App, path)
		cmd.Dir = filepath.Dir(rule.App)
		if err := cmd.Start(); err != nil {
			return errors.New("无法启动指定应用，请重新选择")
		}
		return cmd.Process.Release()
	default:
		return errors.New("请在 CodePaw 中预览此文件")
	}
}

// A one-off selection does not change any associations or saved rules.
func (b *Board) OpenFileWith(ctx context.Context, cwd, name, method string) error {
	path, err := documentPath(cwd, name)
	if err != nil {
		return err
	}
	if !externalFileType(fileExtension(path)) {
		return errors.New("此文件类型不支持外部打开")
	}
	rule := fileRule{Method: method}
	if method == "app" {
		app, err := b.PickFileApplication(ctx)
		if err != nil || app == "" {
			return err
		}
		rule.App = app
		path, err = documentPath(cwd, name)
		if err != nil {
			return err
		}
	}
	return launchDocument(path, rule)
}

func (b *Board) RevealDocument(cwd, name string) error {
	path, err := documentPath(cwd, name)
	if err != nil {
		return err
	}
	return mygo.Shell.RevealItem(path)
}
