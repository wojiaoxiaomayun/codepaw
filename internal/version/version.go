// Package version keeps package.json, Windows resources and release tags in sync.
package version

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// Releases are stable major.minor.patch versions that also fit a Windows VERSIONINFO.
type Version [3]uint16

func Parse(s string) (Version, error) {
	var v Version
	parts := strings.Split(s, ".")
	invalid := fmt.Errorf("无效的版本号 %q", s)
	if len(parts) != len(v) {
		return v, invalid
	}
	for i, part := range parts {
		n, err := strconv.ParseUint(part, 10, 16)
		if err != nil || strconv.FormatUint(n, 10) != part {
			return Version{}, invalid
		}
		v[i] = uint16(n)
	}
	return v, nil
}

func (v Version) String() string               { return fmt.Sprintf("%d.%d.%d", v[0], v[1], v[2]) }
func (v Version) NewerThan(other Version) bool { return slices.Compare(v[:], other[:]) > 0 }

func FromPackage(data []byte) Version {
	var pkg struct{ Version string }
	if err := json.Unmarshal(data, &pkg); err != nil {
		panic(err)
	}
	v, err := Parse(pkg.Version)
	if err != nil {
		panic(err)
	}
	return v
}
