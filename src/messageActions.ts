import {
  isTemporary,
  loadTurns,
  make,
  newTemporaryWorkspace,
  openTask,
  request,
  same,
  toast,
  type Item,
  type Session,
  type Thread,
} from './board'
import { emptyDraft, readImage, type Attachment } from './draft'
import { resolveMcp } from './mcp'
import { userImages, userSections } from './messageContent'
import { mentionsIn } from './fileRefs'

export async function copy(value: string, kind: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast('已复制' + kind)
  } catch {
    toast('无法访问剪贴板，请手动复制')
  }
}

// Reconstruct the editable parts of the original input without sharing the
// composer or turning arbitrary paths from history into file reads.
export async function messageDraft(item: Item, cwd: string) {
  const draft = emptyDraft()
  const parts = userSections(item)
  const pasted = parts.some((p) => p.paste)
  for (const p of parts) {
    if (p.name?.startsWith('角色 · ') && p.text.startsWith('## 角色描述\n')) continue
    if (p.quote) {
      draft.quotes ??= []
      draft.quotes.push(p.quote)
      continue
    }
    if (!p.name) {
      if (p.paste) {
        const from = draft.text.length
        draft.pastes ??= []
        draft.pastes.push({ from, to: from + p.text.length })
      }
      if (!pasted && draft.text) draft.text += '\n'
      draft.text += p.text
      continue
    }
    if (p.threadId) draft.files.push({ kind: 'thread', name: p.name, threadId: p.threadId, size: 0 })
    else if (p.path) draft.files.push({ kind: 'path', name: p.name, data: p.text, size: 0 })
    else
      draft.files.push({
        kind: 'text',
        name: p.name,
        data: p.text,
        size: new TextEncoder().encode(p.text).length,
      })
  }
  if (!pasted) draft.text = draft.text.trimEnd()
  const content = item.content || []
  for (const part of content) {
    if (part.type !== 'skill' || !part.name || !part.path) continue
    const token = '$' + part.name
    if (draft.text === token || draft.text.startsWith(token + ' ')) {
      const offset = token.length + 1
      draft.text = draft.text.slice(offset)
      if (draft.pastes)
        draft.pastes = draft.pastes.map(({ from, to }) => ({ from: from - offset, to: to - offset }))
      else draft.text = draft.text.trimStart()
    }
    draft.files.push({ kind: 'skill', name: part.name, data: part.path, cwd, size: 0 })
  }
  const mentions = mentionsIn(draft.text, draft.pastes)
  if (mentions.length) draft.mentions = mentions.map(({ from, to }) => ({ from, to }))
  const images = userImages(item)
  let missing = content.filter((p) => p.type === 'image' || p.type === 'localImage').length - images.length
  for (const image of images) {
    try {
      if (!image.src) throw new Error()
      const name = image.name || '图片 ' + (draft.files.filter((f) => f.kind === 'image').length + 1)
      let data = image.src
      if (data.startsWith('/_attachments/')) {
        const res = await fetch(data, { redirect: 'error' })
        if (!res.ok) throw new Error()
        const file = await res.blob()
        if (file.size > 12 * 1024 * 1024 || !/^image\/(png|jpeg|gif|webp)$/i.test(file.type))
          throw new Error()
        data = await readImage(file, file.type)
      }
      const attachment: Attachment = {
        kind: 'image',
        name,
        data,
        size: Math.floor((data.length - data.indexOf(',') - 1) * 0.75),
      }
      draft.files.push(attachment)
    } catch {
      missing++
    }
  }
  return { draft, warning: missing ? missing + ' 张图片已不可用，请重新添加' : '' }
}

export async function forkReply(s: Session, lastTurnId: string) {
  if (!lastTurnId || !s.threadId) throw new Error('这条回复缺少轮次信息，请重新打开历史会话')
  const plan = resolveMcp(s.mcp)
  if (plan.error) throw Error(plan.error)
  const cwd = isTemporary(s.cwd) ? await newTemporaryWorkspace() : s.cwd
  const { thread } = await request<{ thread: Thread }>('thread/fork', {
    threadId: s.threadId,
    lastTurnId,
    codePawMcp: plan.config,
    cwd,
    access: s.access,
  })
  if (!thread?.id || thread.id === s.threadId || !same(thread.cwd, cwd))
    throw new Error('新会话与所选项目不匹配')
  const next = make(cwd, s, { ...thread, name: '分支 · ' + s.title }, false)
  next.mcp = s.mcp && JSON.parse(JSON.stringify(s.mcp))
  openTask(next)
  await loadTurns(next)
  toast('已从这条回复新建分支')
}
