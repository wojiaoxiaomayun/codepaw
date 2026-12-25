import type { GitFile, GitPatch } from './git'
import { ruleFor, showDiff } from './fileRules'

export type FileChange = {
  path: string
  diff: string
  kind?: { type: string; movePath?: string | null; move_path?: string | null }
}
type Counts = { additions: number; deletions: number }
export type EditedFile = GitFile & Counts & { patch: GitPatch }
export type EditSummary = Counts & { files: EditedFile[]; cumulative: boolean }

// These binary formats don't participate in text diffs. HTML can be opened
// externally too, but remains a source file for previews and change review.
export function isDocument(path: string) {
  return /\.(?:docx?|xlsx?|pptx?|pdf)$/i.test(path)
}

export function isHtml(path: string) {
  return /\.html?$/i.test(path)
}

// Keep the original patches. Changing a rule must also update historical cards.
export function reviewSummary(edits: EditSummary) {
  const files = edits.files.filter((f) => showDiff(f.path))
  let additions = 0,
    deletions = 0
  for (const file of files) {
    additions += file.additions
    deletions += file.deletions
  }
  return { files, additions, deletions }
}

export function relative(path: string, cwd: string) {
  const clean = (s: string) =>
    s
      .replace(/^\\\\\?\\UNC\\/i, '//')
      .replace(/^\\\\\?\\/, '')
      .replaceAll('\\', '/')
      .replace(/^\.\//, '')
  const base = clean(cwd).replace(/\/+$/, '') + '/'
  const name = clean(path)
  return name.toLowerCase().startsWith(base.toLowerCase()) ? name.slice(base.length) : name
}

// Git may quote a UTF-8 path using octal byte escapes, including on Windows.
function headerPath(raw: string) {
  let path = raw.split('\t')[0]
  if (path.startsWith('"')) {
    try {
      path = JSON.parse(
        path.replace(/(?:\\[0-7]{3})+/g, (bytes) => {
          const octets = bytes
            .split('\\')
            .slice(1)
            .map((b) => parseInt(b, 8))
          return JSON.stringify(new TextDecoder().decode(new Uint8Array(octets))).slice(1, -1)
        }),
      )
    } catch {
      path = path.slice(1, -1)
    }
  }
  return path
}

const hunk = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m

// A turn/diff notification replaces the preceding snapshot. Prefer its net
// changes over the individual tool calls that generated it.
function snapshotChanges(diff: string): FileChange[] {
  const git = /^diff --git /m.test(diff)
  const parts = diff.split(git ? /(?=^diff --git )/m : /(?=^--- .+\r?\n\+\+\+ )/m)
  return parts.flatMap((part) => {
    const header = part.split(/^@@ /m, 1)[0]
    const source = /^--- (.+)$/m.exec(header)?.[1]
    const dest = /^\+\+\+ (.+)$/m.exec(header)?.[1]
    const renameFrom = /^rename from (.+)$/m.exec(header)?.[1]
    const renameTo = /^rename to (.+)$/m.exec(header)?.[1]
    const names = /^diff --git ("a\/.*?"|a\/.*?) ("b\/.*?"|b\/.*)$/m.exec(header)
    const path = (name?: string) => name && headerPath(name).replace(/^[ab]\//, '')
    const before = renameFrom ? headerPath(renameFrom) : path(source || names?.[1])
    const after = renameTo ? headerPath(renameTo) : path(dest || names?.[2])
    const deleted = after === '/dev/null' || /^deleted file mode /m.test(header)
    const added = before === '/dev/null' || /^new file mode /m.test(header)
    const file = deleted ? before : after || before
    if (!file || file === '/dev/null') return []
    const moved = !!(before && after && !added && !deleted && before !== after)
    return [
      {
        path: (moved && before) || file,
        kind: { type: added ? 'add' : deleted ? 'delete' : 'update', movePath: moved ? after : null },
        diff: part,
      },
    ]
  })
}

// Add/delete tool events carry file contents. Updates carry unified hunks.
// Normalize both into the same format as the read-only Git comparison view.
function patchFor(change: FileChange, snapshot: boolean): GitPatch {
  const raw = (change.diff || '').replaceAll('\r\n', '\n')
  const type = change.kind?.type
  const start = raw.search(hunk)
  if (start >= 0) return { text: raw.slice(start), note: '' }
  const contents = !snapshot && (type === 'add' || type === 'delete')
  if (!contents && /^(Binary files .* differ|GIT binary patch)/m.test(raw))
    return { text: '', note: '二进制文件，无法显示文本差异' }
  const body = contents ? raw : raw.replace(/^(?:diff --git |index |--- |\+\+\+ |@@ ).*\n/gm, '')
  const lines = body ? body.replace(/\n$/, '').split('\n') : []
  if (contents) {
    const sign = type === 'add' ? '+' : '-'
    for (let i = 0; i < lines.length; i++) lines[i] = sign + lines[i]
  }
  if (lines.some((line) => /^[+-]/.test(line))) {
    const before = lines.filter((line) => /^[ -]/.test(line)).length
    const after = lines.filter((line) => /^[ +]/.test(line)).length
    return {
      text:
        '@@ -' +
        (before ? 1 : 0) +
        ',' +
        before +
        ' +' +
        (after ? 1 : 0) +
        ',' +
        after +
        ' @@\n' +
        lines.join('\n') +
        '\n',
      note: '',
    }
  }
  if (change.kind?.movePath) return { text: '', note: '文件已重命名，内容未变化' }
  return { text: raw, note: raw ? '' : '没有可显示的文本差异' }
}

export function summarizeChanges(
  cwd: string,
  events: Iterable<FileChange[]>,
  diff?: string,
): EditSummary | undefined {
  const snapshot = diff ? snapshotChanges(diff) : []
  const files = new Map<string, EditedFile>()
  const windows = /^(?:[A-Za-z]:|\\\\)/.test(cwd)
  const key = (path: string) => (windows ? path.toLowerCase() : path)
  let additions = 0,
    deletions = 0,
    cumulative = false
  // Text snapshots sometimes omit binary documents, even when the tool
  // reported them. An empty snapshot still supersedes earlier text edits.
  const useSnapshot = snapshot.length > 0 || (diff !== undefined && !diff.trim())
  const batches = useSnapshot ? [snapshot, ...events] : events
  const covered = new Set<string>()
  for (const changes of batches) {
    for (const change of changes) {
      if (!change.path) continue
      const { type, movePath, move_path } = change.kind || {}
      const from = relative(change.path, cwd)
      const dest = movePath || move_path
      const path = dest ? relative(dest, cwd) : from
      const document = isDocument(path) || /\.(?:png|jpe?g|gif|webp)$/i.test(path)
      if (changes === snapshot) {
        covered.add(key(from))
        covered.add(key(path))
      } else if (useSnapshot) {
        if (covered.has(key(path)) || covered.has(key(from))) continue
        const outputOnly = !change.diff && ruleFor(path)
        if (!document && !outputOnly) continue
      }
      const kind = type === 'add' ? 'A' : type === 'delete' ? 'D' : dest ? 'R' : 'M'
      let file = files.get(key(from)) || files.get(key(path))
      if (file && !useSnapshot && !document) cumulative = true
      if (!file) {
        file = { path, kind, staged: false, additions: 0, deletions: 0, patch: { text: '', note: '' } }
      }
      if (dest) {
        files.delete(key(from))
        file.from ??= from
        file.path = path
      }
      if (kind !== 'M') file.kind = kind
      files.set(key(path), file)
      if (document) {
        file.patch = { text: '', note: '此文档不提供文本差异' }
        continue
      }
      const patch = patchFor(change, changes === snapshot)
      const plus = patch.text.match(/^\+/gm)?.length || 0
      const minus = patch.text.match(/^-/gm)?.length || 0
      additions += plus
      deletions += minus
      file.additions += plus
      file.deletions += minus
      if (file.patch.text && patch.text) {
        if (!file.patch.text.endsWith('\n')) file.patch.text += '\n'
        file.patch.text += patch.text
      } else if (!file.patch.text) file.patch = patch
    }
  }
  if (files.size) return { files: [...files.values()], additions, deletions, cumulative }
}
