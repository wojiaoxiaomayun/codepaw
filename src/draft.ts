import { reactive, ref } from 'vue'
import { resolveParameters, type Values } from './parameters'
import type { McpSelection } from './mcp'
import type { RoleChoice } from './roleTurns'
import { pasteElements, pastePreview, validPastes, type PasteRange, type TextElement } from './pastes'

export type Attachment = {
  kind: 'image' | 'text' | 'path' | 'skill' | 'thread' | 'resource'
  name: string
  size: number
  data?: string
  cwd?: string
  threadId?: string
}
export type ReplyQuote = { text: string; comment: string }
export type Draft = {
  role?: RoleChoice | null
  mcp?: McpSelection
  text: string
  files: Attachment[]
  quotes?: ReplyQuote[]
  pendingFiles?: number
  pastes?: PasteRange[]
  // Inline file mentions and web links, indexed in the original text.
  mentions?: PasteRange[]
}
export type Content = {
  type: string
  text?: string
  url?: string
  path?: string
  name?: string
  text_elements?: TextElement[]
}
export const emptyDraft = (): Draft => ({ text: '', files: [] })
export const hasDraft = (d: Draft) => !!(d.text.trim() || d.files.length || d.quotes?.length)
export const quoteLabel = (quote: ReplyQuote) => quote.comment.trim() || quote.text.trim()
export function draftPreview(draft: Draft) {
  const first = draft.quotes?.[0]
  return (
    pastePreview(draft.text, draft.pastes).trim() || draft.files[0]?.name || (first ? quoteLabel(first) : '')
  )
}
export const reading = (d: Draft) =>
  !!d.pendingFiles || d.files.some((f) => f.kind !== 'thread' && f.data === undefined)
export const preview = ref('')
export const imageURL = (s?: string) => /^data:image\/(png|jpeg|gif|webp);base64,/i.test(s || '')
export const textExtensions = (
  'txt md mdx json jsonl log csv tsv yaml yml toml xml ts tsx js jsx mjs cjs mts cts vue py go rs java c cpp h ' +
  'css html htm sql sh ps1 ini diff patch conf properties svelte php rb cs bat gradle kt tex'
).split(' ')
const MiB = 1024 * 1024

export function readImage(file: Blob, type: string) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = async () => {
      const url = String(reader.result)
      const img = new Image()
      img.src = url
      try {
        await img.decode()
        resolve(url)
      } catch {
        reject(new Error('无法解码图片'))
      }
    }
    reader.onerror = () => reject(new Error('无法读取图片'))
    reader.readAsDataURL(file.slice(0, file.size, type))
  })
}
async function readText(file: File) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  if (text.includes('\0')) throw new Error()
  return text
}

// Reserve space before starting async reads so rapid paste/drop and the send
// button see the same pending attachments, even across layout changes.
export type FileSource = { file?: File; path?: string }
export function attach(draft: Draft, files: FileSource[], report: (s: string) => void) {
  const reads: Promise<unknown>[] = []
  for (const { file, path } of files) {
    const name = file?.name || path?.split(/[\\/]/).pop()
    if (!name) continue
    const fail = (msg: string) => report(name + ' · ' + msg)
    const existing = draft.files.filter((f) => f.kind === 'image' || f.kind === 'text' || f.kind === 'path')
    if (existing.length >= 8) {
      fail('每条消息最多添加 8 个文件')
      break
    }
    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
    const type = file?.type || 'image/' + (ext === 'jpg' ? 'jpeg' : ext)
    const image = /^image\/(png|jpeg|webp|gif)$/i.test(type)
    const text = file?.type.startsWith('text/') || textExtensions.includes(ext)
    const total = existing.reduce((n, f) => n + f.size, 0)
    const textSize = existing.filter((f) => f.kind === 'text').reduce((n, f) => n + f.size, 0)
    const tooLarge =
      file && (total + file.size > 12 * MiB || (!image && text && textSize + file.size > 128 * 1024))
    if (!file?.size || tooLarge || (!image && !text)) {
      if (path) draft.files.push({ kind: 'path', name, data: path, size: 0 })
      else if (!file?.size) fail('文件为空或不可用')
      else if (tooLarge) fail('超过附件大小限制，请用回形针选择本地文件以引用路径')
      else fail('无法取得本地路径，请用回形针选择文件或粘贴完整路径')
      continue
    }
    const part = reactive<Attachment>({ kind: image ? 'image' : 'text', name, size: file.size })
    draft.files.push(part)
    reads.push(
      (image ? readImage(file, type) : readText(file))
        .then((data) => (part.data = data))
        .catch(() => {
          const index = draft.files.indexOf(part)
          if (index < 0) return
          if (path) {
            draft.files[index] = { kind: 'path', name, data: path, size: 0 }
            return
          }
          draft.files.splice(index, 1)
          fail(image ? '图片损坏或无法读取' : '请使用 UTF-8 文本或代码文件')
        }),
    )
  }
  return Promise.all(reads)
}

export function restoreDraft(draft: Draft, current: Draft) {
  const shift = draft.text.length + (draft.text && current.text ? 1 : 0)
  for (const key of ['pastes', 'mentions'] as const) {
    const ranges = [
      ...validPastes(draft.text, draft[key]),
      ...validPastes(current.text, current[key]).map(({ from, to }) => ({
        from: from + shift,
        to: to + shift,
      })),
    ]
    current[key] = ranges.length ? ranges : undefined
  }
  current.text = [draft.text, current.text].filter(Boolean).join('\n')
  current.files.unshift(...draft.files)
  if (draft.mcp) current.mcp = { ...draft.mcp, ...current.mcp }
  if (draft.quotes?.length) current.quotes = [...draft.quotes, ...(current.quotes || [])]
}

// Prefix every quoted line, including blank lines and literal attachment
// markers. Only the user's own comment appears outside the blockquote.
function quoteBlock({ text, comment }: ReplyQuote) {
  const body = text.replace(/^/gm, '> ')
  const note = comment.trim().replaceAll('\n', '\n  ')
  return '[引用回复]\n' + body + (note ? '\n用户评论：' + note : '') + '\n[/引用回复]'
}

export function attachResource(draft: Draft, r: { id: string; name: string }) {
  if (!draft.files.some((f) => f.kind === 'resource' && f.data === r.id))
    draft.files.push({ kind: 'resource', data: r.id, name: r.name, size: 0 })
}

export function inputs(draft: Draft, skillHashes?: Record<string, string>, values?: Values): Content[] {
  const parts: Content[] = []
  const skills = draft.files.filter((f) => f.kind === 'skill')
  const ranges = validPastes(draft.text, draft.pastes)
  const body = ranges.length ? draft.text : draft.text.trim()
  const prompt = [...skills.map((s) => '$' + s.name), body].filter(Boolean).join(' ')
  const snippets = draft.files.flatMap((f) => {
    if (f.kind === 'path') return ['[本地文件 ' + JSON.stringify(f.name) + ']\n' + f.data + '\n[/本地文件]']
    if (f.kind === 'text') return ['[文本附件 ' + JSON.stringify(f.name) + ']\n' + f.data + '\n[/文本附件]']
    if (f.kind === 'thread' && f.threadId)
      return ['[引用会话 ' + JSON.stringify(f.name) + ']\n会话 ID：' + f.threadId + '\n[/引用会话]']
    return []
  })
  const refs = draft.files.filter((f) => f.kind === 'resource').map((f) => f.data || '')
  if (refs.length) {
    const { entries, context: text } = resolveParameters({ refs, text: '' }, values, true)
    if (skillHashes) {
      for (const r of entries) if (r.skill && !r.builtin) skillHashes[r.id] = r.skill.hash
    }
    if (text) snippets.push('[文本附件 "资源库"]\n' + text + '\n[/文本附件]')
  }
  const text = [prompt, ...(draft.quotes || []).map(quoteBlock), ...snippets].filter(Boolean).join('\n\n')
  if (text) {
    const part: Content = { type: 'text', text }
    if (ranges.length) part.text_elements = pasteElements(body, ranges, prompt.slice(0, -body.length))
    parts.push(part)
  }
  for (const file of draft.files) {
    if (file.kind === 'image') parts.push({ type: 'image', url: file.data })
    if (file.kind === 'skill') parts.push({ type: 'skill', name: file.name, path: file.data })
  }
  return parts
}
