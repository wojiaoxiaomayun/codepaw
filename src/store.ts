import { call } from 'mygo-runtime'
import { shallowRef, ref } from 'vue'

export type Snapshot = {
  moveNotice?: string
  temporaryRoot?: string
  version: number
  schedulerError?: string
  state: Record<string, string>
  records: Record<string, unknown[]>
}
export const schedulerError = ref('')
export let workspaceNotice = ''
export const library = shallowRef<Snapshot>({ version: 0, state: {}, records: {} })
export const storeError = ref('')
export const nativeStore = () => library.value.version > 0
export const browserPreview = import.meta.env.DEV && !new URLSearchParams(location.search).has('desktop')
const changes = typeof BroadcastChannel === 'function' ? new BroadcastChannel('codepaw-workspace') : null
export function collection<T>(key: string): T[] {
  return (library.value.records[key] ?? []) as T[]
}

export async function refreshStore() {
  const snapshot = await call<Snapshot>('Board.WorkspaceChanges', library.value.version)
  schedulerError.value = snapshot?.schedulerError || ''
  if (snapshot?.records && snapshot.version > library.value.version) library.value = snapshot
}
export async function writeStore<T = void>(method: string, ...args: unknown[]) {
  if (!nativeStore()) throw new Error('请先连接本机工作区数据库')
  try {
    const result = await call<T>('Board.' + method, ...args)
    changes?.postMessage('updated')
    return result
  } finally {
    await refreshStore()
  }
}
export async function startStore() {
  // The Vite playground has no desktop database. Opt in when testing the IPC adapter.
  if (browserPreview) return
  await refreshStore()
  workspaceNotice = library.value.moveNotice ?? ''
  if (!nativeStore()) {
    throw new Error('未能加载工作区数据库')
  }
  const refresh = () =>
    void refreshStore()
      .then(() => (storeError.value = ''))
      .catch((e) => (storeError.value = String(e)))
  window.addEventListener('focus', refresh)
  changes?.addEventListener('message', refresh)
  window.setInterval(refresh, 2500)
}
