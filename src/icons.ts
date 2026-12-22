import { reactive, watch, type Ref } from 'vue'
import { call, isMyGo } from 'mygo-runtime'
import { savedSettings, type Preferences } from './defaults'

export const desktop = reactive({
  supported: isMyGo() && navigator.userAgent.includes('Windows'),
  exists: false,
  busy: false,
  error: '',
})

function iconKey(accent: Preferences['accent'], light: boolean) {
  return accent + (light ? '-light' : '-dark')
}

// Keep shell writes in order, independent of the faster window previews.
let pending = Promise.resolve()
export function syncDesktop(light: boolean, create = false) {
  const key = iconKey(savedSettings.accent, light)
  desktop.busy = true
  desktop.error = ''
  pending = pending.then(async () => {
    try {
      desktop.exists = await call<boolean>('Board.SyncShortcuts', key, create)
      desktop.error = ''
    } catch (e) {
      desktop.error = '桌面图标同步失败 · ' + (e instanceof Error ? e.message : String(e))
    }
  })
  const request = pending
  void request.then(() => {
    if (request === pending) desktop.busy = false
  })
}

export function useThemeIcons(light: Ref<boolean>, draft: Ref<Preferences | undefined>) {
  if (!isMyGo()) return

  let previews = Promise.resolve()
  const active = () => iconKey(draft.value?.accent ?? savedSettings.accent, light.value)
  watch(
    active,
    (key) => {
      previews = previews
        .then(async () => {
          if (key === active()) await call('Board.WindowIcon', key)
        })
        .catch((e) => console.warn('窗口图标更新失败', e))
    },
    { immediate: true },
  )

  if (desktop.supported) {
    watch([light, () => savedSettings.accent], () => syncDesktop(light.value), { immediate: true })
  }
}
