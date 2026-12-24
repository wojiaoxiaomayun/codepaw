import { call } from 'mygo-runtime'
import { library, nativeStore, refreshStore, writeStore } from './store'
import { commandsPrefix, profileKeys } from './profile'
import type { Attachment, Draft } from './draft'
import type { Snapshot } from './workspace'

// Desktop reads the old profile once. Only the standalone browser preview
// continues to write to the WebView storage format.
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

function draftLength(draft: Draft) {
  let length = draft.text.length
  for (const quote of draft.quotes || []) length += quote.text.length + quote.comment.length
  return length
}

async function legacySnapshot(): Promise<Snapshot | undefined> {
  const raw = localStorage.getItem(key)
  if (!raw) return
  let data: Snapshot
  if (raw === 'db') {
    data = await storage('readonly', (store) => store.get(key))
    if (nativeStore()) {
      ;(await database)?.close()
      database = undefined
    }
  } else data = JSON.parse(raw)
  if (!Array.isArray(data?.panes)) throw Error('旧版工作区快照缺失或损坏')
  // Allow older snapshots without a welcome draft or a pending queue.
  data.initial ??= { text: '', files: [] }
  for (const pane of data.panes) pane.queue ??= []
  return data
}

async function savePreview(data: Snapshot | undefined) {
  if (!data) localStorage.removeItem(key)
  else {
    const drafts = allDrafts(data)
    if (
      drafts.some((d) => d.files.some((f) => f.kind === 'image' || f.kind === 'text')) ||
      drafts.reduce((n, d) => n + draftLength(d), 0) > 250000
    ) {
      await storage('readwrite', (store) => store.put(data, key))
      localStorage.setItem(key, 'db')
      return
    }
    localStorage.setItem(key, JSON.stringify(data))
  }
  if (database) await storage('readwrite', (store) => store.clear())
}

type StoredDraft = Draft & { filesId?: string }
function allDrafts(data: Snapshot): StoredDraft[] {
  return [data.initial, ...data.panes.flatMap((p) => [p.draft, ...p.queue])]
}

// Cache only bundles in the last snapshot. Editing one character or reordering
// the queue should not resend megabytes of unchanged files to the Go process.
type Bundle = { id: string; files: Attachment[] }
let bundles: Bundle[] = []
function sameFiles(a: Attachment[], b: Attachment[]) {
  return (
    a.length === b.length &&
    a.every((f, i) => {
      const g = b[i]
      return (
        f.kind === g.kind &&
        f.name === g.name &&
        f.size === g.size &&
        f.data === g.data &&
        f.cwd === g.cwd &&
        f.threadId === g.threadId
      )
    })
  )
}

// The caller supplies a detached snapshot. Only replace the files in this
// copy, never in a live composer or in the original WebView data.
async function pack(data: Snapshot) {
  const next: Bundle[] = []
  for (const draft of allDrafts(data)) {
    if (typeof draft?.text !== 'string' || !Array.isArray(draft.files)) throw Error('草稿或待发消息损坏')
    const files = draft.files
    if (!files.length) continue
    let bundle = bundles.find((b) => sameFiles(b.files, files)) ?? next.find((b) => sameFiles(b.files, files))
    if (!bundle) {
      const id = await call<string>('Board.PutDraftFiles', JSON.stringify(files))
      if (!id) throw Error('未能保存草稿附件')
      bundle = { id, files }
    }
    if (!next.includes(bundle)) next.push(bundle)
    draft.filesId = bundle.id
    draft.files = []
  }
  bundles = next
  return JSON.stringify(data)
}

export async function importProfile() {
  if (!nativeStore() || library.value.state.profileImported) return
  await navigator.locks.request('codepaw.profile.import', async () => {
    await refreshStore()
    if (library.value.state.profileImported) return
    const entries: Record<string, string> = {}
    const keys = Object.values(profileKeys)
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(commandsPrefix)) keys.push(k)
    }
    for (const k of keys) {
      const raw = localStorage.getItem(k)
      if (raw !== null) entries[k] = raw
    }
    let disabled: boolean
    try {
      disabled = JSON.parse(entries[profileKeys.settings] ?? '{}')?.restoreSessions === false
    } catch {
      throw Error('旧版偏好设置损坏，请修复后重试')
    }
    const data = disabled ? undefined : await legacySnapshot()
    await writeStore('ImportProfile', entries, data ? await pack(data) : '')
  })
}

export async function readRecovery(): Promise<Snapshot | undefined> {
  if (!nativeStore()) return legacySnapshot()
  const raw = await call<string>('Board.SessionRecovery')
  if (!raw) return
  const data: Snapshot = JSON.parse(raw)
  const loaded = new Map<string, Bundle>()
  for (const draft of allDrafts(data)) {
    const id = draft.filesId
    if (!id) continue
    let bundle = loaded.get(id)
    if (!bundle) {
      const files = JSON.parse(await call<string>('Board.TodoFiles', id))
      if (!Array.isArray(files) || !files.length) throw Error('找不到草稿附件')
      bundle = { id, files }
      loaded.set(id, bundle)
    }
    draft.files = bundle.files.map((f) => ({ ...f }))
    delete draft.filesId
  }
  bundles = [...loaded.values()]
  return data
}

export async function saveRecovery(data: Snapshot | undefined) {
  if (!nativeStore()) return savePreview(data)
  if (!data) {
    // Saving the disabled preference clears the SQLite record atomically.
    bundles = []
    return
  }
  await call('Board.SaveRecovery', await pack(data))
}
