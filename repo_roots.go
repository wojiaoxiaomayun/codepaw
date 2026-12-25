package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
)

type repositoryRoots struct {
	Git       string `json:"git"`
	SVN       string `json:"svn"`
	PreferSVN bool   `json:"preferSvn"`
}

func svnCheckout(dir string) bool {
	m, err := os.Lstat(filepath.Join(dir, ".svn"))
	return err == nil && m.IsDir()
}

// The default follows the closest boundary (including Git worktree files).
// Only the version control page needs to keep walking for a second provider.
func findRepositories(cwd string, firstOnly bool) (roots repositoryRoots) {
	if !filepath.IsAbs(cwd) {
		return roots
	}
	for dir := filepath.Clean(cwd); ; dir = filepath.Dir(dir) {
		if roots.Git == "" {
			if _, err := os.Lstat(filepath.Join(dir, ".git")); err == nil {
				roots.Git = dir
				if firstOnly {
					return roots
				}
			}
		}
		if roots.SVN == "" && svnCheckout(dir) {
			roots.SVN = dir
			roots.PreferSVN = roots.Git == ""
			if firstOnly {
				return roots
			}
		}
		if (roots.Git != "" && roots.SVN != "") || filepath.Dir(dir) == dir {
			return roots
		}
	}
}

// Keep the picker available if one of the clients is missing or failed.
func (b *Board) RepositoryRoots(cwd string) repositoryRoots {
	return findRepositories(cwd, false)
}

func (b *Board) RepositoryStatus(ctx context.Context, cwd, provider string) (gitStatus, error) {
	roots := b.RepositoryRoots(cwd)
	var status gitStatus
	var err error
	switch provider {
	case "":
		if roots.PreferSVN {
			provider = "svn"
		} else {
			provider = "git"
		}
	case "git", "svn":
		if (provider == "git" && roots.Git == "") || (provider == "svn" && roots.SVN == "") {
			return status, errors.New("所选版本库已不存在，请重新选择")
		}
	default:
		return status, errors.New("未知的版本控制系统")
	}
	if provider == "svn" {
		status, err = svnStatus(ctx, roots.SVN, false)
	} else {
		status, err = b.gitStatus(ctx, cwd)
	}
	if roots.Git != "" && roots.SVN != "" {
		status.Roots = &roots
	}
	return status, err
}
