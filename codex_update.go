package main

import (
	"archive/zip"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
)

// OpenAI's Windows deployment link is mutable. Never accept a download URL,
// package name or command from the WebView.
const (
	codexPackageURL = "https://persistent.oaistatic.com/codex-app-prod/ChatGPT-x64.msix"
	codexPublisher  = "CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B"
	codexMaxSize    = 2 << 30
)

type codexRelease struct {
	Current string `json:"current"`
	Latest  string `json:"latest"`
	Size    int64  `json:"size"`
	etag    string
}

type codexUpdater struct {
	request      sync.Mutex
	available    codexRelease
	closeRequest atomic.Pointer[codexCloseRequest]
}

type codexCloseRequest struct {
	id       string
	approved chan struct{}
}

var codexProgress = mygo.NewEvent[int]("codex-update-progress")

func packageVersion(s string) ([4]uint16, error) {
	var v [4]uint16
	parts := strings.Split(s, ".")
	invalid := errors.New("无法识别 Codex 桌面版版本号")
	if len(parts) != len(v) {
		return v, invalid
	}
	for i, p := range parts {
		n, err := strconv.ParseUint(p, 10, 16)
		if err != nil || strconv.FormatUint(n, 10) != p {
			return v, invalid
		}
		v[i] = uint16(n)
	}
	return v, nil
}

func (r codexRelease) newer() bool {
	current, err := packageVersion(r.Current)
	latest, err2 := packageVersion(r.Latest)
	return err == nil && err2 == nil && slices.Compare(latest[:], current[:]) > 0
}

func codexPackageRequest(ctx context.Context, transport http.RoundTripper, method, etag string) (*http.Response, error) {
	client := http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	req, err := http.NewRequestWithContext(ctx, method, codexPackageURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", displayName+"/"+appVersion.String())
	req.Header.Set("Accept-Encoding", "identity")
	if etag != "" {
		req.Header.Set("If-Match", etag)
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, errors.New("连接 OpenAI 更新服务失败，请检查网络和代理设置")
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		if res.StatusCode == http.StatusPreconditionFailed {
			return nil, errors.New("Codex 安装包已变化，请重新检查")
		}
		return nil, fmt.Errorf("无法获取 Codex 更新（HTTP %d）", res.StatusCode)
	}
	return res, nil
}

func (u *codexUpdater) check(ctx context.Context, transport http.RoundTripper, current string) (codexRelease, error) {
	u.available = codexRelease{}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	// The CDN publishes the MSIX identity as blob metadata. A check sends
	// only a HEAD request, even if an update is available.
	res, err := codexPackageRequest(ctx, transport, http.MethodHead, "")
	if err != nil {
		return codexRelease{}, err
	}
	defer res.Body.Close()
	r := codexRelease{Current: current, Latest: res.Header.Get("X-Ms-Meta-Package_version"), Size: res.ContentLength, etag: res.Header.Get("ETag")}
	if _, err := packageVersion(r.Latest); err != nil || res.Header.Get("X-Ms-Meta-Package_identity") != "OpenAI.Codex" ||
		res.Header.Get("X-Ms-Meta-Architecture") != "x64" || r.Size <= 0 || r.Size > codexMaxSize {
		return codexRelease{}, errors.New("OpenAI 未返回有效的 Codex 桌面版更新信息")
	}
	if !r.newer() {
		return codexRelease{Current: current}, nil
	}
	u.available = r
	return r, nil
}

// Windows validates the signature during deployment. First verify the package
// identity and exact version so a changed CDN response can't select another app.
func (r codexRelease) verify(f *os.File) error {
	invalid := errors.New("Codex 安装包无效或版本已变化，请重新检查")
	reader, err := zip.NewReader(f, r.Size)
	if err != nil {
		return invalid
	}
	body, err := reader.Open("AppxManifest.xml")
	if err != nil {
		return invalid
	}
	defer body.Close()
	var manifest struct {
		XMLName  xml.Name `xml:"Package"`
		Identity struct {
			Name                  string `xml:",attr"`
			Publisher             string `xml:",attr"`
			ProcessorArchitecture string `xml:",attr"`
			Version               string `xml:",attr"`
		}
	}
	data, err := io.ReadAll(io.LimitReader(body, 1<<20))
	if err != nil || len(data) >= 1<<20 || xml.Unmarshal(data, &manifest) != nil {
		return invalid
	}
	id := manifest.Identity
	if id.Name != "OpenAI.Codex" || id.Publisher != codexPublisher || id.ProcessorArchitecture != "x64" || id.Version != r.Latest {
		return invalid
	}
	return nil
}

func (r codexRelease) download(ctx context.Context, transport http.RoundTripper, f *os.File, progress func(int)) error {
	defer f.Close()
	res, err := codexPackageRequest(ctx, transport, http.MethodGet, r.etag)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.ContentLength != r.Size || (r.etag != "" && res.Header.Get("ETag") != r.etag) {
		return errors.New("Codex 安装包已变化，请重新检查")
	}
	// At most 100 progress events, independent of the transfer rate.
	var written int64
	for i := 1; i <= 100; i++ {
		n, err := io.CopyN(f, res.Body, r.Size*int64(i)/100-written)
		if err != nil {
			return errors.New("Codex 下载未完成，请检查网络和磁盘空间")
		}
		written += n
		progress(i)
	}
	if n, err := res.Body.Read(make([]byte, 1)); n != 0 || err != io.EOF {
		return errors.New("Codex 安装包大小不符，请重新检查")
	}
	return r.verify(f)
}
