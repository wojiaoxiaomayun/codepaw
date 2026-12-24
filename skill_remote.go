package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type remoteSkill struct {
	Source   string `json:"source"`
	ID       string `json:"skillId"`
	Name     string `json:"name"`
	Installs int    `json:"installs"`
}

// Only repository slugs and literal skill names reach npx. No shell, flags,
// local paths or user-provided executable names are accepted.
var remoteRepo = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}/[A-Za-z0-9_][A-Za-z0-9_.-]{0,159}$`)
var remoteName = regexp.MustCompile(`^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,127}$`)

func (b *Board) skillProxy() networkProxy {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.proxy
}

func (b *Board) SearchSkills(ctx context.Context, query string) ([]remoteSkill, error) {
	query = strings.TrimSpace(query)
	if query == "" || len(query) > 200 {
		return nil, errors.New("请输入技能名称")
	}
	ctx, cancel := context.WithTimeout(ctx, 18*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", "https://skills.sh/api/search?limit=20&q="+url.QueryEscape(query), nil)
	if err != nil {
		return nil, err
	}
	transport := b.skillProxy().transport()
	defer transport.CloseIdleConnections()
	client := http.Client{Transport: transport}
	res, err := client.Do(req)
	if err != nil {
		return nil, errors.New("无法连接 skills.sh，请检查网络或直接输入所有者/仓库名")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("技能搜索暂不可用（HTTP %d），可直接输入所有者/仓库名", res.StatusCode)
	}
	var data struct {
		Skills []remoteSkill `json:"skills"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&data); err != nil {
		return nil, errors.New("无法读取技能搜索结果")
	}
	result := []remoteSkill{}
	for _, s := range data.Skills {
		if remoteRepo.MatchString(s.Source) && remoteName.MatchString(s.ID) {
			result = append(result, s)
		}
		if len(result) == 20 {
			break
		}
	}
	return result, nil
}

func npxSkills(ctx context.Context, dir, source, name string) (*exec.Cmd, error) {
	if !remoteRepo.MatchString(source) || name != "" && !remoteName.MatchString(name) {
		return nil, errors.New("请填写有效的 GitHub 仓库和技能名称")
	}
	bin, err := exec.LookPath("npx")
	if err != nil {
		return nil, errors.New("未找到 npx，请安装 Node.js 并重启 CodePaw，或从 ZIP 导入")
	}
	args := []string{"--yes", "--ignore-scripts", "skills@1.12.2", "add", source, "--agent", "codex", "--copy", "--yes", "--no-config", "--no-telemetry", "--no-lockfile", "--no-gitignore"}
	if name != "" {
		args = append(args, "--skill", name)
	}
	// A standard Windows Node install exposes npx.cmd. Invoke npm's JS
	// entry point via node directly instead of interpolating a cmd line.
	if strings.EqualFold(filepath.Ext(bin), ".cmd") || strings.EqualFold(filepath.Ext(bin), ".bat") {
		js := filepath.Join(filepath.Dir(bin), "node_modules", "npm", "bin", "npx-cli.js")
		if fi, e := os.Stat(js); e != nil || !fi.Mode().IsRegular() {
			return nil, errors.New("未找到 npm 的 npx-cli.js，请检查 Node.js 安装")
		}
		bin, err = exec.LookPath("node")
		if err != nil {
			return nil, errors.New("未找到 Node.js")
		}
		args = append([]string{js}, args...)
	}
	cmd := exec.CommandContext(ctx, bin, args...)
	hideConsole(cmd)
	cmd.Dir = dir
	cmd.WaitDelay = 3 * time.Second
	return cmd, nil
}

func (b *Board) fetchSkills(ctx context.Context, dir, source, name string) error {
	cmd, err := npxSkills(ctx, dir, source, name)
	if err != nil {
		return err
	}
	cmd.Env = append(b.skillProxy().environment(os.Environ()), "CI=1", "GIT_TERMINAL_PROMPT=0", "NO_COLOR=1", "DISABLE_TELEMETRY=1", "npm_config_fetch_retries=1")
	out := &limitedOutput{limit: 16384}
	cmd.Stdout, cmd.Stderr = out, out
	var tree portTracker
	defer tree.close()
	cmd.Cancel = func() error {
		tree.stopCommand("skills")
		return cmd.Process.Kill()
	}
	if err = cmd.Start(); err != nil {
		return fmt.Errorf("无法启动 npx · %w", err)
	}
	_ = tree.attachTerminal("skills", dir, cmd.Process)
	err = cmd.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		log := strings.ToLower(out.String())
		switch {
		case strings.Contains(log, "no matching skill"), strings.Contains(log, "no skills found"):
			return errors.New("仓库中未找到该技能，请核对技能名或只输入仓库名")
		case strings.Contains(log, "clone"), strings.Contains(log, "repository not found"):
			return errors.New("无法下载仓库，请检查仓库地址、Git 安装和网络连接")
		default:
			return fmt.Errorf("npx 安装失败（%v），请检查 npm 网络和仓库名称，或改用 ZIP", err)
		}
	}
	return nil
}
