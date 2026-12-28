import { nextTick, watch, type Ref } from 'vue'
import { readRecovery, saveRecovery } from './recovery'
import {
  boardGroup,
  boardOrigin,
  boardProject,
  connected,
  message,
  focus,
  groupFilter,
  loadTurns,
  make,
  projectFilter,
  sessions,
  toast,
} from './board'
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

function draft(d: Draft): Draft {
  return {
    role: d.role && JSON.parse(JSON.stringify(d.role)),
    text: d.text,
    mcp: d.mcp && JSON.parse(JSON.stringify(d.mcp)),
    quotes: d.quotes?.map(({ text, comment }) => ({ text, comment })),
    pastes: d.pastes?.map(({ from, to }) => ({ from, to })),
    mentions: d.mentions?.map(({ from, to }) => ({ from, to })),
    files: d.files.filter((f) => f.kind === 'thread' || f.data !== undefined).map((f) => ({ ...f })),
  }
}
function snapshot(layout: Layout) {
  if (!savedSettings.restoreSessions) return
  const panes = sessions.value.filter(
    (s) =>
      s.visibility === 'open' ||
      s.visibility === 'minimized' ||
      (s.visibility === 'background' && !s.taskRun) ||
      hasDraft(s.draft) ||
      s.queue.length,
  )
  return {
    grouped: layout.grouped.value,
    columns: layout.columns.value,
    compact: layout.compact.value,
    collapsed: layout.collapsed.value,
    initial: draft(layout.initial.value),
    project: layout.draftProject.value,
    groupFilter: boardGroup.value,
    projectFilter: boardProject.value,
    focus: panes.findIndex((s) => s.key === (boardOrigin.value?.focus ?? focus.value)),
    panes: panes.map((s) => ({
      cwd: s.cwd,
      draftScope: s.draftScope,
      id: s.threadId,
      role: s.role && JSON.parse(JSON.stringify(s.role)),
      roleReady: s.roleReady,
      title: s.title,
      visibility: s.visibility,
      model: s.model,
      effort: s.effort,
      access: s.access,
      mcp: s.mcp && JSON.parse(JSON.stringify(s.mcp)),
      draft: draft(s.draft),
      queue: s.queue.filter((q) => q.id !== s.sending || s.rolePreparing).map((q) => draft(q.draft)),
    })),
  }
}
export type Snapshot = NonNullable<ReturnType<typeof snapshot>>

// Serialize writes, coalescing edits while the previous IPC is in flight.
// A slow attachment write must never replace a more recent draft.
let pending: Snapshot | undefined | null = null
let saving = false
async function save(data: Snapshot | undefined) {
  pending = data
  if (saving) return
  saving = true
  while (pending !== null) {
    const next = pending
    pending = null
    try {
      await saveRecovery(next)
    } catch (e) {
      toast('无法保存会话和草稿 · ' + message(e))
    }
  }
  saving = false
}

// Load before mounting the composer so a slow disk cannot overwrite new input.
let startup: Snapshot | undefined
let recoveryError = ''
export async function prepareWorkspace() {
  if (!savedSettings.restoreSessions) return
  try {
    startup = await readRecovery()
  } catch (e) {
    recoveryError = message(e)
  }
}

export async function restoreWorkspace(layout: Layout) {
  try {
    if (recoveryError) throw Error(recoveryError)
    const data = savedSettings.restoreSessions && startup
    startup = undefined
    if (data) {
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
        s.visibility = p.visibility === 'open' || p.visibility === 'minimized' ? p.visibility : 'background'
        s.draft = p.draft
        if (p.role !== undefined) s.role = p.role
        if (p.roleReady !== undefined) s.roleReady = p.roleReady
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
  } catch (e) {
    recoveryError = message(e)
    toast('上次的工作区未能完整恢复，已暂停保存草稿 · ' + recoveryError)
  }
  watch(
    () => snapshot(layout),
    (data) => {
      // Only an explicit opt-out may discard a damaged recovery record.
      if (!data) recoveryError = ''
      if (!recoveryError) void save(data)
    },
  )
}
