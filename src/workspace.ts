import { nextTick, watch, type Ref } from 'vue'
import { connected, focus, groupFilter, loadTurns, make, projectFilter, sessions, toast } from './board'
import { savedSettings, type SessionConfig } from './defaults'
import { emptyDraft, hasDraft, type Draft } from './draft'

type Layout = {
  initial: Ref<Draft>
  draftProject: Ref<string>
  grouped: Ref<boolean>
  columns: Ref<boolean>
  compact: Ref<boolean>
  collapsed: Ref<boolean>
}

const key = 'codepaw.workspace.v1'
let database: Promise<IDBDatabase> | undefined
function open() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(key, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('data')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}
async function storage(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest) {
  const db = await open()
  return new Promise<any>((resolve, reject) => {
    const tx = db.transaction('data', mode)
    const request = action(tx.objectStore('data'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}

function draft(d: Draft): Draft {
  return {
    text: d.text,
    mcp: d.mcp && JSON.parse(JSON.stringify(d.mcp)),
    quotes: d.quotes?.map(({ text, comment }) => ({ text, comment })),
    pastes: d.pastes?.map(({ from, to }) => ({ from, to })),
    mentions: d.mentions?.map(({ from, to }) => ({ from, to })),
    files: d.files.filter((f) => f.kind === 'thread' || f.data !== undefined).map((f) => ({ ...f })),
  }
}
function draftLength(draft: Draft) {
  let length = draft.text.length
  for (const quote of draft.quotes || []) length += quote.text.length + quote.comment.length
  return length
}

function snapshot(layout: Layout) {
  if (!savedSettings.restoreSessions) return
  const panes = sessions.value.filter(
    (s) => s.visibility === 'open' || (s.visibility === 'background' && !s.taskRun) || hasDraft(s.draft) || s.queue.length,
  )
  return {
    grouped: layout.grouped.value,
    columns: layout.columns.value,
    compact: layout.compact.value,
    collapsed: layout.collapsed.value,
    initial: draft(layout.initial.value),
    project: layout.draftProject.value,
    groupFilter: groupFilter.value,
    projectFilter: projectFilter.value,
    focus: panes.findIndex((s) => s.key === focus.value),
    panes: panes.map((s) => ({
      cwd: s.cwd,
      draftScope: s.draftScope,
      id: s.threadId,
      title: s.title,
      visibility: s.visibility,
      model: s.model,
      effort: s.effort,
      access: s.access,
      mcp: s.mcp && JSON.parse(JSON.stringify(s.mcp)),
      draft: draft(s.draft),
      queue: s.queue.filter((q) => q.id !== s.sending).map((q) => draft(q.draft)),
    })),
  }
}
type Snapshot = NonNullable<ReturnType<typeof snapshot>>

// Simple text edits survive an immediate exit. Large attachments use IndexedDB
// rather than exhausting the shared localStorage quota.
let revision = 0
async function save(data: Snapshot | undefined) {
  const id = ++revision
  try {
    const large = localStorage.getItem(key) === 'db'
    if (!data) localStorage.removeItem(key)
    else {
      const drafts = [data.initial, ...data.panes.flatMap((p) => [p.draft, ...p.queue])]
      if (
        drafts.some((d) => d.files.some((f) => f.kind === 'image' || f.kind === 'text')) ||
        drafts.reduce((n, d) => n + draftLength(d), 0) > 250000
      ) {
        await storage('readwrite', (store) => store.put(data, key))
        if (id === revision) localStorage.setItem(key, 'db')
        return
      }
      localStorage.setItem(key, JSON.stringify(data))
    }
    if (large || database) await storage('readwrite', (store) => store.clear())
  } catch {
    toast('无法保存会话和草稿，请检查本机存储空间')
  }
}

export async function restoreWorkspace(layout: Layout) {
  try {
    const raw = savedSettings.restoreSessions && localStorage.getItem(key)
    if (raw) {
      const data: Snapshot =
        raw === 'db' ? await storage('readonly', (store) => store.get(key)) : JSON.parse(raw)
      if (!Array.isArray(data?.panes)) throw Error()
      layout.grouped.value = !!data.grouped
      layout.columns.value = !!data.columns
      layout.compact.value = !!data.compact
      layout.collapsed.value = !!data.collapsed
      layout.initial.value = data.initial || emptyDraft()
      groupFilter.value = data.groupFilter || ''
      projectFilter.value = data.projectFilter || ''
      const restore: ReturnType<typeof make>[] = []
      for (const [i, p] of data.panes.entries()) {
        if (!p.cwd && (p.id || !p.draftScope)) continue
        if (p.id && sessions.value.some((s) => s.threadId === p.id)) continue
        const config: SessionConfig = {
          model: p.model,
          effort: p.effort,
          access: ['read-only', 'workspace', 'full'].includes(p.access) ? p.access : 'read-only',
        }
        const s = make(
          p.cwd,
          config,
          p.id ? { id: p.id, name: p.title, cwd: p.cwd, updatedAt: 0 } : undefined,
          false,
        )
        if (!p.cwd) s.draftScope = p.draftScope
        s.title = p.title
        s.visibility = p.visibility === 'open' ? 'open' : 'background'
        s.draft = p.draft
        s.mcp = p.mcp
        s.queue = p.queue.map((draft) => ({ id: crypto.randomUUID(), draft }))
        s.queuePaused = !!s.queue.length
        if (i === data.focus) focus.value = s.key
        if (s.threadId) restore.push(s)
      }
      await nextTick()
      layout.draftProject.value = data.project || ''
      // Loading history is read-only. Never resume the server thread or a task
      // on startup, even if the previous process exited with a turn in flight.
      watch(
        connected,
        () => {
          for (const s of restore) if (!s.active && !s.items.length) void loadTurns(s)
        },
        { once: true },
      )
    }
  } catch {
    toast('上次的工作区未能完整恢复')
  }
  watch(() => snapshot(layout), save, { immediate: true })
}
