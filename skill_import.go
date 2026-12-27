package main

import (
	"archive/zip"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/egoist/mygo"
	"github.com/google/uuid"
)

type skillCandidate struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Path        string `json:"path"`
}

type skillImport struct {
	dir    string
	cancel context.CancelFunc
	done   chan struct{}
	timer  *time.Timer
	dirs   []string
}

func (b *Board) ReleaseSkillImport(id string) {
	if value, ok := b.skillImports.LoadAndDelete(id); ok {
		job := value.(*skillImport)
		job.cancel()
		<-job.done
		if job.timer != nil {
			job.timer.Stop()
		}
		_ = os.RemoveAll(job.dir)
	}
}

func (b *Board) PrepareSkillImport(ctx context.Context, id, mode, source, name string) (items []skillCandidate, err error) {
	if _, e := uuid.Parse(id); e != nil {
		return nil, errors.New("无效的导入请求")
	}
	var archive string
	switch mode {
	case "zip":
		picked, e := mygo.Dialog.Open(mygo.OpenDialogOptions{Parent: mygo.CallerWindow(ctx), Title: "选择技能 ZIP 压缩包", Filters: []mygo.FileFilter{{Name: "ZIP 压缩包", Extensions: []string{"zip"}}}})
		if e != nil || len(picked) == 0 || picked[0] == "" {
			return nil, e
		}
		archive = picked[0]
	case "remote":
	default:
		return nil, errors.New("未知的技能来源")
	}
	return b.prepareSkillImport(ctx, id, mode, source, name, archive)
}

func (b *Board) AppPrepareSkillZip(ctx context.Context, id, grant, job string) ([]skillCandidate, error) {
	params, err := b.appInputs(id, grant, "resources", "import_skill", "preview_skill")
	if err != nil {
		return nil, err
	}
	path, _ := params["path"].(string)
	if !filepath.IsAbs(path) || !strings.EqualFold(filepath.Ext(path), ".zip") {
		return nil, errors.New("请提供 ZIP 压缩包完整路径")
	}
	if _, err = uuid.Parse(job); err != nil {
		return nil, err
	}
	return b.prepareSkillImport(ctx, job, "zip", "", "", path)
}

func (b *Board) prepareSkillImport(ctx context.Context, id, mode, source, name, archive string) (items []skillCandidate, err error) {
	dir, e := workspaceTempDir("codepaw-skill-")
	if e != nil {
		return nil, e
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	job := &skillImport{dir: dir, cancel: cancel, done: make(chan struct{})}
	if _, loaded := b.skillImports.LoadOrStore(id, job); loaded {
		_ = os.RemoveAll(dir)
		return nil, errors.New("技能正在导入")
	}
	defer func() {
		close(job.done)
		if err != nil {
			b.ReleaseSkillImport(id)
		}
	}()
	base := dir
	if mode == "zip" {
		err = extractSkillZip(ctx, archive, dir)
	} else {
		err = b.fetchSkills(ctx, dir, source, name)
		for _, part := range []string{".agents", "skills"} {
			if err != nil {
				break
			}
			base = filepath.Join(base, part)
			if fi, e := os.Lstat(base); e != nil || !fi.IsDir() {
				err = errors.New("npx 未在当前目录安装任何技能，请核对来源和技能名称")
			}
		}
	}
	if err == nil {
		items, job.dirs, err = discoverSkills(ctx, base)
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return nil, errors.New("获取技能超时，请检查网络后重试")
	}
	if err != nil {
		return nil, err
	}
	job.timer = time.AfterFunc(12*time.Hour, func() { b.ReleaseSkillImport(id) })
	return items, nil
}

func (b *Board) ReadImportedSkill(id string, index int) (*resource, error) {
	value, ok := b.skillImports.Load(id)
	if !ok {
		return nil, errors.New("导入已失效，请重新选择")
	}
	job := value.(*skillImport)
	<-job.done
	if index < 0 || index >= len(job.dirs) {
		return nil, errors.New("请选择有效的技能")
	}
	return b.readSkillFolder(job.dirs[index])
}

func discoverSkills(ctx context.Context, base string) ([]skillCandidate, []string, error) {
	root, err := os.OpenRoot(base)
	if err != nil {
		return nil, nil, err
	}
	defer root.Close()
	var items []skillCandidate
	var dirs []string
	var invalid error
	err = fs.WalkDir(root.FS(), ".", func(key string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if entry.IsDir() {
			if entry.Name() == ".git" || entry.Name() == "__MACOSX" {
				return fs.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() {
			return errors.New("技能包不能包含链接或特殊文件")
		}
		if entry.Name() != "SKILL.md" {
			return nil
		}
		if len(items) >= 256 {
			return errors.New("技能数量超过 256，请指定要导入的技能")
		}
		data, e := limitedText(root, filepath.FromSlash(key), 500000)
		if e != nil {
			invalid = e
			return nil
		}
		doc, e := readSkillDocument([]byte(data))
		if e != nil {
			invalid = e
			return nil
		}
		parent := path.Dir(key)
		dirs = append(dirs, filepath.Join(base, filepath.FromSlash(parent)))
		items = append(items, skillCandidate{Name: doc.name, Description: doc.description, Path: parent})
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	if len(items) == 0 {
		if invalid != nil {
			return nil, nil, invalid
		}
		return nil, nil, errors.New("未找到 SKILL.md，请选择包含技能的压缩包或仓库")
	}
	return items, dirs, nil
}

func extractSkillZip(ctx context.Context, archive, dir string) error {
	return extractZip(ctx, archive, dir, skillLimit, 8192)
}

func extractZip(ctx context.Context, archive, dir string, limit int64, maxFiles int) error {
	if fi, e := os.Stat(archive); e != nil || !fi.Mode().IsRegular() || fi.Size() > limit+(8<<20) {
		return errors.New("无法打开 ZIP 或压缩包过大")
	}
	z, err := zip.OpenReader(archive)
	if err != nil {
		return errors.New("无法读取 ZIP，请选择完整且未加密的压缩包")
	}
	defer z.Close()
	if len(z.File) > maxFiles {
		return errors.New("ZIP 中的文件和目录过多")
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	remaining := limit
	for _, file := range z.File {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		key := strings.TrimSuffix(file.Name, "/")
		if !fs.ValidPath(key) || key == "." || strings.ContainsAny(key, `\:`) || !filepath.IsLocal(key) || len(key) > 1024 || file.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("ZIP 中包含无效路径或链接 · %.160s", key)
		}
		for _, part := range strings.Split(key, "/") {
			if strings.TrimRight(part, ". ") != part {
				return errors.New("ZIP 中的路径不能以空格或句点结尾")
			}
		}
		if strings.HasPrefix(key, "__MACOSX/") || file.FileInfo().IsDir() {
			continue
		}
		if !file.Mode().IsRegular() || file.Flags&1 != 0 {
			return errors.New("不支持加密或特殊类型的 ZIP 文件")
		}
		if file.UncompressedSize64 > uint64(remaining) {
			return fmt.Errorf("解压后的内容不能超过 %d MB", limit>>20)
		}
		dest := filepath.FromSlash(key)
		if err = root.MkdirAll(filepath.Dir(dest), 0700); err != nil {
			return err
		}
		src, e := file.Open()
		if e != nil {
			return e
		}
		out, e := root.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			src.Close()
			return fmt.Errorf("无法创建 ZIP 文件，可能有重名路径 · %s", key)
		}
		n, e := io.Copy(out, io.LimitReader(src, remaining+1))
		e = errors.Join(e, src.Close(), out.Close())
		if e != nil || n > remaining || uint64(n) != file.UncompressedSize64 {
			return errors.New("ZIP 校验失败或解压内容超过限制")
		}
		remaining -= n
	}
	return nil
}
