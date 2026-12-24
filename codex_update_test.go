package main

import (
	"archive/zip"
	"bytes"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
)

func TestCodexReleaseCheck(t *testing.T) {
	u := new(codexUpdater)
	head := http.Header{}
	head.Set("x-ms-meta-package_identity", "OpenAI.Codex")
	head.Set("x-ms-meta-architecture", "x64")
	head.Set("etag", `"release"`)
	size := int64(855231348)
	status := http.StatusOK
	transport := updateTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() != codexPackageURL || req.Method != http.MethodHead || req.Header.Get("Authorization") != "" {
			t.Fatal(req)
		}
		return &http.Response{StatusCode: status, Header: head, ContentLength: size, Body: http.NoBody}, nil
	})
	check := func(version string) (codexRelease, error) {
		head.Set("x-ms-meta-package_version", version)
		return u.check(t.Context(), transport, "26.1218.9.0")
	}
	for _, older := range []string{"26.1218.9.0", "26.1217.12345.0", "25.9999.9.9"} {
		if got, err := check(older); err != nil || got.Latest != "" || got.Current != "26.1218.9.0" {
			t.Fatal(got, err)
		}
	}
	for _, newer := range []string{"26.1218.10.0", "26.1218.9.1", "27.0.0.0"} {
		if got, err := check(newer); err != nil || got.Latest != newer || u.available != got || got.Size != size || got.etag != `"release"` {
			t.Fatal(got, err)
		}
	}
	for _, invalid := range []string{"", "1.2.3", "1.2.3.65536", "1.2.3.4.5", "1.2.-3.4", "1.2.3.04", "26.3.4.5-alpha"} {
		if _, err := check(invalid); err == nil || u.available.Latest != "" {
			t.Fatal("accepted or retained stale release", invalid)
		}
	}
	for _, field := range []string{"x-ms-meta-package_identity", "x-ms-meta-architecture"} {
		old := head.Get(field)
		head.Set(field, "other")
		if _, err := check("26.1218.10.0"); err == nil {
			t.Fatal(field)
		}
		head.Set(field, old)
	}
	status = http.StatusTemporaryRedirect
	head.Set("location", "https://example.org/elsewhere.msix")
	if _, err := check("26.1218.10.0"); err == nil {
		t.Fatal("accepted redirect")
	}
	status = http.StatusOK
	size = codexMaxSize + 1
	if _, err := check("26.1218.10.0"); err == nil {
		t.Fatal("oversize")
	}
}

func TestCodexPackageDownload(t *testing.T) {
	const version = "26.1218.6710.0"
	manifest := fmt.Sprintf(`<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"><Identity Name="OpenAI.Codex" Version="%s" ProcessorArchitecture="x64" Publisher="%s"/></Package>`, version, codexPublisher)
	for _, test := range []string{"valid", "version", "publisher", "architecture", "identity", "etag", "truncated", "extra", "not-zip"} {
		t.Run(test, func(t *testing.T) {
			xml := manifest
			switch test {
			case "version":
				xml = strings.Replace(xml, version, "26.1218.6711.0", 1)
			case "publisher":
				xml = strings.Replace(xml, codexPublisher, "CN=unknown", 1)
			case "architecture":
				xml = strings.Replace(xml, "x64", "arm64", 1)
			case "identity":
				xml = strings.Replace(xml, "OpenAI.Codex", "Other", 1)
			}
			var buf bytes.Buffer
			w := zip.NewWriter(&buf)
			file, err := w.Create("AppxManifest.xml")
			mustOK(t, err)
			_, err = io.WriteString(file, xml)
			mustOK(t, err)
			mustOK(t, w.Close())
			r := codexRelease{Latest: version, Size: int64(buf.Len()), etag: `"release"`}
			transport := updateTransport(func(req *http.Request) (*http.Response, error) {
				if req.Method != http.MethodGet || req.URL.String() != codexPackageURL || req.Header.Get("If-Match") != r.etag {
					t.Fatal(req)
				}
				header := http.Header{}
				header.Set("ETag", r.etag)
				switch test {
				case "etag":
					header.Set("ETag", `"other"`)
				case "truncated":
					buf.Truncate(buf.Len() - 1)
				case "extra":
					buf.WriteByte(1)
				case "not-zip":
					clear(buf.Bytes())
				}
				return &http.Response{StatusCode: 200, Header: header, ContentLength: r.Size, Body: io.NopCloser(&buf)}, nil
			})
			tmp, err := os.CreateTemp(t.TempDir(), "test-*.msix")
			mustOK(t, err)
			progress := 0
			err = r.download(t.Context(), transport, tmp, func(percent int) {
				if percent <= progress || percent > 100 {
					t.Fatal(percent)
				}
				progress = percent
			})
			if test == "valid" {
				if err != nil || progress != 100 {
					t.Fatal(progress, err)
				}
			} else if err == nil {
				t.Fatalf("accepted %s", test)
			}
		})
	}
}
