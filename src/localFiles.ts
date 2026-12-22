import { call, onFileDrop } from 'mygo-runtime'
import { textExtensions, type FileSource } from './draft'

// File.name in a WebView contains no directory. Match the native paths to the
// exact transfer, without guessing a path from the current project or fakepath.
function matchFiles(files: File[], paths: string[]): FileSource[] {
  const remaining = paths.slice()
  return files.map((file) => {
    const index = remaining.findIndex((path) => path.split(/[\\/]/).pop() === file.name)
    return { file, path: index < 0 ? undefined : remaining.splice(index, 1)[0] }
  })
}

export async function chooseFiles(): Promise<FileSource[]> {
  // MyGo serializes the bounded []byte payloads as base64. Only the native
  // dialog reads them. Files with no inline payload remain path references.
  const picked = await call<{ path: string; data?: string }[]>('Board.ChooseAttachments', textExtensions)
  return picked.map(({ path, data }) => {
    if (!data) return { path }
    const raw = atob(data)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    return { path, file: new File([bytes], path.split(/[\\/]/).pop()!) }
  })
}

export async function pastedFiles(list?: FileList): Promise<FileSource[]> {
  const files = Array.from(list || [])
  const paths = window.mygo?.platform
    ? await call<string[] | null>('Board.ClipboardFiles').catch(() => null)
    : null
  if (!files.length) return (paths || []).map((path) => ({ path }))
  return matchFiles(files, paths || [])
}

export async function droppedFiles(event: DragEvent): Promise<FileSource[]> {
  const files = Array.from(event.dataTransfer?.files || [])
  if (!window.mygo?.platform || !files.length) return files.map((file) => ({ file }))
  // MyGo delivers the companion native event asynchronously. Old WebViews
  // and virtual transfers can supply just the browser File objects.
  const paths = await new Promise<string[]>((resolve) => {
    const stop = onFileDrop((drop) => {
      if (drop.x !== Math.round(event.clientX) || drop.y !== Math.round(event.clientY)) return
      if (!drop.paths.some((path) => files.some((file) => file.name === path.split(/[\\/]/).pop()))) return
      clearTimeout(timer)
      stop()
      resolve(drop.paths)
    })
    const timer = setTimeout(() => {
      stop()
      resolve([])
    }, 750)
  })
  return matchFiles(files, paths)
}
