import { call, callWith, isMyGo, on } from 'mygo-runtime'
import { computed, onMounted, reactive, watch } from 'vue'
import { version } from '../package.json'
import { appName, message, proxyBusy, toast } from './board'
import { savedSettings } from './defaults'

export const appVersion = version
export const releasesUrl = 'https://github.com/wojiaoxiaomayun/codepaw/releases'
export const canUpdate = isMyGo() && window.mygo?.platform === 'win32'
export const update = reactive({
  busy: '' as '' | 'checking' | 'downloading',
  restartBlocked: false,
  latest: '',
  checked: false,
  ready: false,
  error: '',
})
export const appUpdateHint = computed(() =>
  update.ready
    ? 'v' + update.latest + ' 已就绪，重启后生效'
    : update.latest
      ? '可更新至 v' + update.latest
      : '',
)

type CodexRelease = { current: string; latest: string; size: number }
type ClosePrompt = { id: string; instances: number[]; processes: number }
export const codexUpdate = reactive({
  release: null as CodexRelease | null,
  busy: '' as '' | 'checking' | 'downloading' | 'installing',
  progress: 0,
  closePrompt: null as ClosePrompt | null,
  approving: false,
  closeApproved: false,
  ready: false,
  error: '',
})
const codexHint = computed(() => {
  if (codexUpdate.ready) return 'Codex 已更新，重启 CodePaw 后生效'
  return codexUpdate.release?.latest ? 'Codex 可更新至 ' + codexUpdate.release.latest : ''
})
export const updateHint = computed(() => [appUpdateHint.value, codexHint.value].filter(Boolean).join(' · '))

export const codexStatus = computed(() => {
  const { busy, progress, ready, release } = codexUpdate
  if (codexUpdate.closePrompt) return '等待确认关闭 ChatGPT…'
  if (busy === 'checking') return '正在检查 Codex 版本…'
  if (busy === 'downloading') return '正在下载 ' + progress + '%'
  if (busy === 'installing' && codexUpdate.closeApproved) return '正在关闭 ChatGPT 并安装更新…'
  if (busy === 'installing') return 'Windows 正在验证并安装…'
  if (ready) return '已更新，重启 CodePaw 后生效'
  if (!release) return '检查 OpenAI 官方桌面版'
  if (!release.current) return '未检测到桌面版，独立 CLI 请通过原渠道更新'
  if (!release.latest) return '桌面版已是最新版本'
  return '可更新至 ' + release.latest + ' · ' + Math.ceil(release.size / 1048576) + ' MiB'
})

export async function checkCodexUpdate() {
  if (!canUpdate || codexUpdate.busy || codexUpdate.ready) return
  codexUpdate.busy = 'checking'
  codexUpdate.error = ''
  try {
    codexUpdate.release = await call<CodexRelease>(
      'Board.CheckCodexUpdate',
      savedSettings.proxyMode,
      savedSettings.proxyAddress,
    )
  } catch (e) {
    codexUpdate.release = null
    codexUpdate.error = message(e)
  } finally {
    codexUpdate.busy = ''
  }
}

let codexDownload: AbortController | undefined
export function cancelCodexDownload() {
  if (!codexUpdate.approving && (codexUpdate.busy === 'downloading' || codexUpdate.closePrompt))
    codexDownload?.abort()
}

export async function confirmCodexClose() {
  const id = codexUpdate.closePrompt?.id
  if (!id || codexUpdate.approving || proxyBusy.value) return
  codexUpdate.approving = true
  try {
    await call('Board.ConfirmCodexClose', id)
    if (codexUpdate.closePrompt?.id === id) {
      codexUpdate.closeApproved = true
      codexUpdate.closePrompt = null
    }
  } catch (e) {
    if (codexUpdate.closePrompt?.id === id) {
      codexUpdate.error = message(e)
      codexDownload?.abort()
    }
  } finally {
    codexUpdate.approving = false
  }
}

export async function installCodexUpdate() {
  const release = codexUpdate.release
  if (codexUpdate.busy || !release?.latest || codexUpdate.ready || proxyBusy.value) return
  codexUpdate.error = ''
  codexUpdate.busy = 'downloading'
  codexUpdate.progress = 0
  const controller = (codexDownload = new AbortController())
  const stopClose = on<ClosePrompt>('codex-update-close', (prompt) => {
    if (!controller.signal.aborted) codexUpdate.closePrompt = prompt
  })
  const stop = on<number>('codex-update-progress', (percent) => {
    codexUpdate.progress = percent
    if (percent === 100) codexUpdate.busy = 'installing'
  })
  try {
    const warning = await callWith<string>(
      'Board.InstallCodexUpdate',
      [release.latest, savedSettings.proxyMode, savedSettings.proxyAddress],
      { signal: controller.signal },
    )
    codexUpdate.ready = !warning
    codexUpdate.error = warning || ''
    codexUpdate.release = { current: release.latest, latest: '', size: 0 }
    if (warning) toast(warning)
  } catch (e) {
    if (!controller.signal.aborted) codexUpdate.error = message(e)
  } finally {
    stop()
    stopClose()
    codexUpdate.closePrompt = null
    codexUpdate.closeApproved = false
    codexDownload = undefined
    codexUpdate.busy = ''
  }
}

export async function openCodexStore() {
  try {
    await call('Board.OpenCodexStore')
  } catch (e) {
    codexUpdate.error = message(e)
  }
}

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
    toast(appName + ' ' + appUpdateHint.value)
  } catch (e) {
    update.error = message(e)
  } finally {
    update.busy = ''
  }
}

export const restartDisabled = computed(
  () =>
    update.restartBlocked ||
    update.busy === 'downloading' ||
    codexUpdate.busy === 'downloading' ||
    codexUpdate.busy === 'installing',
)
export async function restartForUpdate() {
  if ((!update.ready && !codexUpdate.ready) || restartDisabled.value || codexDownload) return
  const source = update.ready ? update : codexUpdate
  source.error = ''
  try {
    await call('Board.RestartForUpdate')
  } catch (e) {
    source.error = message(e)
  }
}

// The timer belongs to the app, so closing Settings never interrupts an update.
export function useAutoUpdate() {
  onMounted(() => {
    if (!canUpdate) return
    // Only a successful manual Codex install sets ready. Wait for any
    // concurrent CodePaw download, and never retry a declined restart.
    watch(
      () => codexUpdate.ready && !update.busy,
      () => {
        if (update.restartBlocked) {
          toast('Codex 已更新，请处理完设置中的操作后手动重启 CodePaw')
          return
        }
        toast('Codex 已更新，正在重启 CodePaw…')
        void restartForUpdate()
      },
      { once: true },
    )
    function schedule(enabled: () => boolean, check: () => Promise<void>) {
      watch(
        enabled,
        (active, _, onCleanup) => {
          if (!active) return
          void check()
          const timer = window.setInterval(check, 6 * 60 * 60 * 1000)
          onCleanup(() => window.clearInterval(timer))
        },
        { immediate: true },
      )
    }
    schedule(() => savedSettings.autoUpdate, () => checkUpdate(true))
    schedule(() => savedSettings.checkCodex, checkCodexUpdate)
  })
}
