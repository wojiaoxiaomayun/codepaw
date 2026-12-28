import { call } from 'mygo-runtime'
import { isPreviewImage } from './fileRefs'

export type PreviewImage = { src: string; size: number; source?: string }

export async function readText(cwd: string, path: string) {
  const text = await call<string>('Board.PreviewFile', cwd, path)
  if (typeof text !== 'string') throw Error('请在桌面版中预览文件')
  return text
}

export async function readImage(cwd: string, path: string): Promise<PreviewImage> {
  // Keep untrusted SVG in image mode. Never insert its markup into the WebView.
  if (/\.svg$/i.test(path)) {
    const source = await readText(cwd, path)
    return {
      source,
      src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source),
      size: new TextEncoder().encode(source).byteLength,
    }
  }
  const image = await call<{ type: string; data: string; size: number }>('Board.PreviewImage', cwd, path)
  if (!image?.data || !/^image\/(png|jpeg|gif|webp)$/.test(image.type)) throw Error('无法读取图片')
  return { src: 'data:' + image.type + ';base64,' + image.data, size: image.size }
}

// A README in docs/ may reference ../assets/ but cannot leave the project.
// Outside a project, only load images within the opened document's folder.
export function documentImagePath(document: string, url: string, external = false) {
  let path: string
  try {
    path = decodeURIComponent(url.split(/[?#]/, 1)[0]).replaceAll('\\', '/')
  } catch {
    return
  }
  if (path.startsWith('/') || /[:\x00-\x1f]/.test(path) || !isPreviewImage(path)) return
  const parts = document.split('/').slice(0, -1)
  const boundary = external ? parts.length : 0
  for (const part of path.split('/')) {
    if (part === '..') {
      if (parts.length <= boundary) return
      parts.pop()
    } else if (/^\.git[ .]*$/i.test(part)) return
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}
