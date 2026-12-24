import { ref } from 'vue'
import { browserPreview, library, writeStore } from './store'

export const profileKeys = {
  settings: 'codepaw.sessionDefaults.v1',
  groups: 'codepaw.projectGroups.v1',
  marks: 'codepaw.threadMarks.v1',
  recent: 'codepaw.recentResources',
}
export const commandsPrefix = 'codepaw.commands.v1:'

// The standalone Vite preview has no Go backend. Desktop modules may be
// evaluated before boot, so never infer preview mode from an empty snapshot.
const previewVersion = ref(0)
if (browserPreview) window.addEventListener('storage', () => previewVersion.value++)

export function profileValue(key: string) {
  if (!browserPreview) return library.value.state[key] ?? ''
  void previewVersion.value
  return localStorage.getItem(key) ?? ''
}

export async function saveProfile(key: string, value: unknown, previous = profileValue(key)) {
  const raw = JSON.stringify(value)
  if (browserPreview) {
    localStorage.setItem(key, raw)
    previewVersion.value++
    return
  }
  await writeStore('SaveProfile', key, raw, previous)
}
