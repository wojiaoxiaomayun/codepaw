import { call, isMyGo } from 'mygo-runtime'
import { computed, onMounted, reactive, watch } from 'vue'
import { version } from '../package.json'
import { appName, message, toast } from './board'
import { savedSettings } from './defaults'

export const appVersion = version
export const releasesUrl = 'https://github.com/wojiaoxiaomayun/codepaw/releases'
export const canUpdate = isMyGo() && window.mygo?.platform === 'win32'
export const update = reactive({
  busy: '' as '' | 'checking' | 'downloading',
  latest: '',
  checked: false,
  ready: false,
  error: '',
})
export const updateHint = computed(() =>
  update.ready
    ? 'v' + update.latest + ' 已就绪，重启后生效'
    : update.latest
      ? '可更新至 v' + update.latest
      : '',
)

export async function checkUpdate(automatic = false) {
  if (!canUpdate || update.busy || update.ready) return
  update.error = ''
  update.busy = 'checking'
  try {
    update.latest = await call<string>('Board.CheckUpdate', savedSettings.proxyMode, savedSettings.proxyAddress)
    update.checked = true
  } catch (e) {
    update.latest = ''
    update.checked = false
    update.error = message(e)
    return
  } finally {
    update.busy = ''
  }
  if (automatic && savedSettings.autoUpdate && update.latest) await installUpdate()
}

export async function installUpdate() {
  if (update.busy || !update.latest || update.ready) return
  update.error = ''
  update.busy = 'downloading'
  try {
    await call('Board.InstallUpdate', update.latest, savedSettings.proxyMode, savedSettings.proxyAddress)
    update.ready = true
    toast(appName + ' ' + updateHint.value)
  } catch (e) {
    update.error = message(e)
  } finally {
    update.busy = ''
  }
}

export async function restartForUpdate() {
  if (!update.ready) return
  update.error = ''
  try {
    await call('Board.RestartForUpdate')
  } catch (e) {
    update.error = message(e)
  }
}

// The timer belongs to the app, so closing Settings never interrupts an update.
export function useAutoUpdate() {
  onMounted(() => {
    if (!canUpdate) return
    watch(
      () => savedSettings.autoUpdate,
      (enabled, _, onCleanup) => {
        if (!enabled) return
        void checkUpdate(true)
        const timer = window.setInterval(() => void checkUpdate(true), 6 * 60 * 60 * 1000)
        onCleanup(() => window.clearInterval(timer))
      },
      { immediate: true },
    )
  })
}
