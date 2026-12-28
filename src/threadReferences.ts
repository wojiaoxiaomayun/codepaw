import {
  message,
  openBrowser,
  openTask,
  openThread,
  request,
  same,
  sessions,
  titleOf,
  toast,
  type Thread,
} from './board'
import type { Draft } from './draft'
import { isWebUrl, threadIdFromUrl } from './fileRefs'

export function threadChoices(history: Thread[], query: string, cwd: string, exclude?: string) {
  const choices = new Map<string, Thread & { active?: boolean; opened?: boolean }>()
  for (const s of sessions.value) {
    if (!s.threadId || s.threadId === exclude || !s.title.toLowerCase().includes(query)) continue
    choices.set(s.threadId, {
      id: s.threadId,
      name: s.title,
      cwd: s.cwd,
      updatedAt: s.started / 1000,
      active: s.active,
      opened: s.visibility === 'open',
    })
  }
  for (const t of history) {
    if (
      t.id &&
      t.id !== exclude &&
      !choices.has(t.id) &&
      (t.name || t.preview || '').toLowerCase().includes(query)
    )
      choices.set(t.id, t)
  }
  const rank = (t: Thread & { active?: boolean; opened?: boolean }) =>
    Number(!!cwd && !!t.cwd && same(cwd, t.cwd)) * 4 + Number(!!t.active) * 2 + Number(!!t.opened)
  return [...choices.values()].sort((a, b) => rank(b) - rank(a) || b.updatedAt - a.updatedAt)
}

export async function openReference(threadId: string) {
  const session = sessions.value.find((s) => s.threadId === threadId)
  if (session) return openTask(session, false)
  try {
    const { thread } = await request<{ thread: Thread }>('thread/read', { threadId, includeTurns: false })
    if (thread?.id !== threadId || !thread.cwd) throw new Error('找不到原会话')
    await openThread(thread, (s) => openTask(s, false))
  } catch (error) {
    toast('无法打开原会话 · ' + message(error))
  }
}

export function openContentLink(url: string, onThread?: () => void) {
  const id = threadIdFromUrl(url)
  if (id) {
    onThread?.()
    void openReference(id)
  } else if (isWebUrl(url)) void openBrowser(url)
}

export function attachThread(draft: Draft, t: Thread) {
  if (draft.files.some((f) => f.kind === 'thread' && f.threadId === t.id)) return toast('已引用该会话')
  draft.files.push({ kind: 'thread', threadId: t.id, name: titleOf(t), size: 0, cwd: t.cwd })
}
