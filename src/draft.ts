import { reactive, ref } from 'vue'

export type Attachment = {
  kind: 'image' | 'text' | 'skill' | 'thread'
  name: string
  size: number
  data?: string
  cwd?: string
  threadId?: string
}
export type Draft = { text: string; files: Attachment[] }
export type Content = { type: string; text?: string; url?: string; path?: string; name?: string }
export const emptyDraft = (): Draft => ({ text: '', files: [] })
export const hasDraft = (d: Draft) => !!(d.text.trim() || d.files.length)
export const reading = (d: Draft) => d.files.some((f) => f.kind !== 'thread' && f.data === undefined)
export const preview = ref('')
export const imageURL = (s?: string) => /^data:image\/(png|jpeg|gif|webp);base64,/i.test(s || '')
export const fileTypes =
  'image/png,image/jpeg,image/webp,image/gif,text/*,.md,.json,.log,.csv,.yaml,.yml,.toml,.xml,.ts,.tsx,.js,.jsx,.vue,.py,.go,.rs,.java,.c,.cpp,.h,.css,.html,.sql,.sh,.ps1,.ini,.diff,.patch'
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
export function attach(draft: Draft, files: FileList, report: (s: string) => void) {
  for (const file of files) {
    const ext = file.name.split('.').pop()?.toLowerCase()
    const type = file.type || 'image/' + (ext === 'jpg' ? 'jpeg' : ext)
    const image = /^image\/(png|jpeg|webp|gif)$/i.test(type)
    const fail = (msg: string) => report(file.name + ' · ' + msg)
    if (!file.size) {
      fail('文件为空')
      continue
    }
    const existing = draft.files.filter((f) => f.kind === 'image' || f.kind === 'text')
    if (existing.length >= 8) {
      fail('每条消息最多添加 8 个文件')
      continue
    }
    if (!image && file.type.startsWith('image/')) {
      fail('请选择 PNG、JPEG、WebP 或 GIF 图片')
      continue
    }
    const total = existing.reduce((n, f) => n + f.size, 0)
    if (total + file.size > 12 * MiB) {
      fail('每条消息的附件合计不能超过 12 MB')
      continue
    }
    if (
      !image &&
      existing.filter((f) => f.kind === 'text').reduce((n, f) => n + f.size, 0) + file.size > 128 * 1024
    ) {
      fail('仅支持图片和合计 128 KB 以内的 UTF-8 文本或代码')
      continue
    }
    const part = reactive<Attachment>({ kind: image ? 'image' : 'text', name: file.name, size: file.size })
    draft.files.push(part)
    void (image ? readImage(file, type) : readText(file))
      .then((data) => (part.data = data))
      .catch(() => {
        const index = draft.files.indexOf(part)
        if (index < 0) return
        draft.files.splice(index, 1)
        fail(image ? '图片损坏或无法读取' : '请使用 UTF-8 文本或代码文件')
      })
  }
}

export function inputs(draft: Draft): Content[] {
  const parts: Content[] = []
  const skills = draft.files.filter((f) => f.kind === 'skill')
  const prompt = [...skills.map((s) => '$' + s.name), draft.text.trim()].filter(Boolean).join(' ')
  const snippets = draft.files.flatMap((f) => {
    if (f.kind === 'text') return ['[文本附件 ' + JSON.stringify(f.name) + ']\n' + f.data + '\n[/文本附件]']
    if (f.kind === 'thread' && f.threadId)
      return ['[引用会话 ' + JSON.stringify(f.name) + ']\n会话 ID：' + f.threadId + '\n[/引用会话]']
    return []
  })
  const text = [prompt, ...snippets].filter(Boolean).join('\n\n')
  if (text) parts.push({ type: 'text', text })
  for (const file of draft.files) {
    if (file.kind === 'image') parts.push({ type: 'image', url: file.data })
    if (file.kind === 'skill') parts.push({ type: 'skill', name: file.name, path: file.data })
  }
  return parts
}
