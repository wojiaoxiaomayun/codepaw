package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// The zero value inherits the environment. Never alter the parent process:
// ordinary Git commands and other applications keep their own network settings.
type networkProxy struct {
	direct  bool
	address string
}

func parseProxy(mode, address string) (networkProxy, error) {
	switch mode {
	case "auto":
		return networkProxy{}, nil
	case "direct":
		return networkProxy{direct: true}, nil
	case "manual":
		address = strings.TrimSpace(address)
		u, err := url.Parse(address)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" ||
			u.User != nil || (u.Path != "" && u.Path != "/") || strings.ContainsAny(address, "?#\\") ||
			strings.HasSuffix(u.Host, ":") || len(address) > 1024 {
			return networkProxy{}, errors.New("请输入 HTTP 或 HTTPS 代理地址，不含账号、密码、路径或参数")
		}
		if port := u.Port(); port != "" {
			n, err := strconv.Atoi(port)
			if err != nil || n < 1 || n > 65535 {
				return networkProxy{}, errors.New("代理端口应在 1 到 65535 之间")
			}
		}
		return networkProxy{address: u.Scheme + "://" + u.Host}, nil
	default:
		return networkProxy{}, errors.New("无效的代理模式")
	}
}

func (p networkProxy) environment(base []string) []string {
	if p == (networkProxy{}) {
		return base
	}
	env := make([]string, 0, len(base)+4)
	for _, pair := range base {
		key, _, _ := strings.Cut(pair, "=")
		switch strings.ToUpper(key) {
		case "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY":
			continue
		}
		env = append(env, pair)
	}
	if p.direct {
		return append(env, "NO_PROXY=*")
	}
	return append(env, "HTTP_PROXY="+p.address, "HTTPS_PROXY="+p.address, "ALL_PROXY="+p.address,
		"NO_PROXY=localhost,127.0.0.1,::1")
}

type connectionTest struct {
	Message string `json:"message"`
	Warning bool   `json:"warning"`
	Millis  int64  `json:"millis"`
}

// Test the draft in a separate process. It cannot disconnect a live thread,
// mutate saved settings or send a task to the model.
func (b *Board) TestProxy(ctx context.Context, mode, address string) (connectionTest, error) {
	p, err := parseProxy(mode, address)
	if err != nil {
		return connectionTest{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	cmd, err := codexCommand(ctx, p)
	if err != nil {
		return connectionTest{}, err
	}
	c, err := launch(cmd, func(string) {})
	if err != nil {
		return connectionTest{}, errors.New("无法启动测试用的 Codex 服务，请检查本机安装和配置")
	}
	defer c.stop()
	result, err := testProvider(ctx, c, p)
	if ctx.Err() != nil {
		return connectionTest{}, errors.New("连接测试超时，请检查网络和代理地址")
	}
	return result, err
}

func testProvider(ctx context.Context, c *client, p networkProxy) (connectionTest, error) {
	// model/list may come from Codex's cache. Use a remote read instead.
	var providers struct {
		DefaultProviderID string
		Data              []struct{ ID, BaseURL string }
	}
	raw, err := c.call(ctx, "modelProvider/list", object{})
	if err != nil || json.Unmarshal(raw, &providers) != nil || providers.DefaultProviderID == "" {
		return connectionTest{}, errors.New("无法读取 Codex 模型服务配置，请检查 Codex 版本和配置")
	}
	base := ""
	for _, entry := range providers.Data {
		if entry.ID == providers.DefaultProviderID {
			base = entry.BaseURL
			break
		}
	}
	if providers.DefaultProviderID == "openai" {
		var auth struct{ Account *struct{ Type string } }
		raw, err = c.call(ctx, "account/read", object{"refreshToken": false})
		if err != nil || json.Unmarshal(raw, &auth) != nil || auth.Account == nil {
			return connectionTest{}, errors.New("请先登录 Codex 再测试连接")
		}
		if auth.Account.Type == "chatgpt" {
			start := time.Now()
			_, err := c.call(ctx, "account/rateLimits/read", object{"excludeResetCreditDetails": true})
			if err != nil {
				return connectionTest{}, errors.New("Codex 额度查询失败，请检查网络、代理或登录状态")
			}
			return connectionTest{Message: "连接成功，已通过 Codex 查询账号额度", Millis: time.Since(start).Milliseconds()}, nil
		}
		if base == "" {
			base = os.Getenv("OPENAI_BASE_URL")
		}
		if base == "" {
			base = "https://api.openai.com/v1"
		}
	}
	return p.probeModels(ctx, base)
}

// Keep proxy selection local to the client. Redirects are evaluated again
// with the same settings, including the loopback exception.
func (p networkProxy) transport() *http.Transport {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	switch {
	case p.direct:
		transport.Proxy = nil
	case p.address != "":
		transport.Proxy = func(req *http.Request) (*url.URL, error) {
			host := req.URL.Hostname()
			if strings.EqualFold(host, "localhost") || net.ParseIP(host).IsLoopback() {
				return nil, nil
			}
			return url.Parse(p.address)
		}
	}
	return transport
}

// API-key and custom providers may not implement account/rateLimits/read.
// Probe only the configured service. Never forward API credentials, expose
// response bodies, or follow redirects to a different destination.
func (p networkProxy) probeModels(ctx context.Context, base string) (connectionTest, error) {
	u, err := url.Parse(base)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil {
		return connectionTest{}, errors.New("当前模型服务没有可用于测试的地址")
	}
	u.RawQuery, u.Fragment = "", ""
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.JoinPath("models").String(), nil)
	if err != nil {
		return connectionTest{}, errors.New("无法创建模型服务连接测试")
	}
	transport := p.transport()
	defer transport.CloseIdleConnections()
	client := http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	start := time.Now()
	res, err := client.Do(req)
	if err != nil {
		return connectionTest{}, errors.New("无法连接模型服务，请检查代理地址、网络和证书")
	}
	res.Body.Close()
	test := connectionTest{Millis: time.Since(start).Milliseconds()}
	switch {
	case res.StatusCode == http.StatusProxyAuthRequired:
		return connectionTest{}, errors.New("代理要求身份验证，请使用无需认证的代理")
	case res.StatusCode >= 200 && res.StatusCode < 300:
		test.Message = "模型服务可达，未验证 API 密钥"
	case res.StatusCode == http.StatusUnauthorized:
		test.Message, test.Warning = "服务可达，未携带 API 密钥（HTTP 401）", true
	default:
		test.Message, test.Warning = fmt.Sprintf("服务返回 HTTP %d，未能确认模型可用", res.StatusCode), true
	}
	return test, nil
}
