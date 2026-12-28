import { ref } from 'vue'

export const branchRevision = ref(0)

export type GitFile = {
  svn?: { dir?: boolean; missing?: boolean; props?: boolean }
  path: string
  from?: string
  kind: string
  staged: boolean
  blocked?: string
  discardable?: boolean
}
export type RepositoryRoots = { git: string; svn: string; preferSvn: boolean }
export type GitStatus = {
  roots?: RepositoryRoots
  svn?: boolean
  root: string
  branch: string
  version: string
  files: GitFile[]
  upstream?: string
  ahead: number
  behind: number
  operation?: string
}
export type GitAction =
  'commit' | 'commitUpdate' | 'commitSync' | 'commitPush' | 'sync' | 'pull' | 'finish' | 'abort'
export type SyncResult = {
  commit?: string
  merged?: boolean
  pushed?: boolean
  conflict?: boolean
  problem?: string
}
export type GitConflict = {
  text: string
  stamp: string
  note: string
  oursDeleted: boolean
  theirsDeleted: boolean
  missing: boolean
}
export type Resolution = {
  path: string
  stamp: string
  choice: 'ours' | 'theirs' | 'worktree' | 'result'
  text: string
}
export type GitPatch = { text: string; note: string; properties?: string }

export const changeNames: Record<string, string> = {
  P: '属性变更',
  M: '已修改',
  A: '已添加',
  D: '已删除',
  R: '已重命名',
  C: '复制',
  T: '类型变更',
  U: '未解决的冲突',
  '?': '未跟踪',
}
export function fileKey(f: GitFile) {
  return (f.staged ? 'index:' : 'work:') + f.path
}

export function svnSelectable(file: GitFile) {
  return !file.blocked && file.kind !== 'U' && !(file.svn?.dir && file.kind === '?')
}

export type IgnoreChange = { ignore: string; dir: string }
type TreeRow = { key: string; depth: number; name: string; path: string; file?: GitFile; folderKey?: string }
type Folder = { folders: Map<string, Folder>; files: GitFile[]; change?: GitFile }
export function fileTree(files: GitFile[], folded: Set<string>, scope: string) {
  const folder = (): Folder => ({ folders: new Map(), files: [] })
  const root = folder()
  for (const f of files) {
    let at = root
    const directory = f.svn?.dir && f.path !== '.'
    const parts = f.path.replace(/\/$/, '').split('/')
    if (!directory) parts.pop()
    for (const part of parts) {
      if (!at.folders.has(part)) at.folders.set(part, folder())
      at = at.folders.get(part)!
    }
    if (directory) at.change = f
    else at.files.push(f)
  }
  const rows: TreeRow[] = []
  function visit(dir: Folder, prefix: string, depth: number) {
    for (let [name, child] of dir.folders) {
      while (!child.change && !child.files.length && child.folders.size === 1) {
        const [suffix, next] = child.folders.entries().next().value!
        name += '/' + suffix
        child = next
      }
      const key = prefix + name + '/'
      const file = child.change
      rows.push({
        key: file ? fileKey(file) : key,
        name,
        depth,
        path: file?.path ?? key.slice(scope.length + 1),
        file,
        folderKey: child.files.length || child.folders.size ? key : undefined,
      })
      if (!folded.has(key)) visit(child, key, depth + 1)
    }
    for (const file of dir.files)
      rows.push({
        file,
        key: fileKey(file),
        depth,
        path: file.path,
        name: file.path.replace(/\/$/, '').split('/').pop()!,
      })
  }
  visit(root, scope + '/', 0)
  return rows
}

export type Line = { number: number; text: string; sign: '' | '+' | '-'; highlight?: [number, number] }
export type DiffRow = { left?: Line; right?: Line; heading?: string }
function markChange(a: Line, b: Line) {
  const x = a.text,
    y = b.text,
    n = Math.min(x.length, y.length)
  let start = 0,
    end = 0
  while (start < n && x[start] === y[start]) start++
  while (end < n - start && x[x.length - end - 1] === y[y.length - end - 1]) end++
  if (start + end > 0) {
    a.highlight = [start, x.length - end]
    b.highlight = [start, y.length - end]
  }
}

// Keep replacement runs aligned and reset both line numbers at every hunk.
export function parsePatch(patch: string, split: boolean) {
  const rows: DiffRow[] = []
  const removed: Line[] = [],
    added: Line[] = []
  let before = 0,
    after = 0,
    additions = 0,
    deletions = 0,
    hunks = 0
  function flush() {
    for (let i = 0; i < Math.min(removed.length, added.length); i++) markChange(removed[i], added[i])
    if (split) {
      for (let i = 0; i < Math.max(removed.length, added.length); i++)
        rows.push({ left: removed[i], right: added[i] })
    } else {
      for (const left of removed) rows.push({ left })
      for (const right of added) rows.push({ right })
    }
    removed.length = added.length = 0
  }
  for (const line of patch.split(/\r?\n/)) {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (match) {
      flush()
      before = Number(match[1])
      after = Number(match[2])
      rows.push({ heading: line })
      hunks++
    } else if (hunks && line.startsWith('-')) {
      removed.push({ number: before++, text: line.slice(1), sign: '-' })
      deletions++
    } else if (hunks && line.startsWith('+')) {
      added.push({ number: after++, text: line.slice(1), sign: '+' })
      additions++
    } else if (hunks && line.startsWith(' ')) {
      flush()
      const text = line.slice(1)
      rows.push({ left: { number: before++, text, sign: '' }, right: { number: after++, text, sign: '' } })
    }
  }
  flush()
  return { rows, additions, deletions, hunks }
}
