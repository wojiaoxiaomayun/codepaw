<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { call } from 'mygo-runtime'
import { FolderOpen, FolderSync, RotateCw, Trash2 } from 'lucide-vue-next'
import InfoHint from './InfoHint.vue'
import { message } from './board'

type Location = { current: string; pending?: string; previous?: string; problem?: string }
type CacheReport = { bytes: number; files: number; skipped: number }
const windows = window.mygo?.platform === 'win32'
defineProps<{ unsaved: boolean; updating: boolean }>()
const moving = defineModel<boolean>('moving', { required: true })
const busy = defineModel<boolean>('busy', { required: true })
const location = ref<Location>()
const selected = ref('')
const error = ref('')
const cacheStatus = ref('')
const confirming = ref(false)

function resetCache() {
  confirming.value = false
  cacheStatus.value = ''
}
function cacheSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KB'
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(1) + ' MB'
  return (bytes / 1024 ** 3).toFixed(2) + ' GB'
}
function inspectCache(clear: boolean) {
  return run(async () => {
    resetCache()
    cacheStatus.value = clear ? '正在清理旧缓存…' : '正在检查旧缓存…'
    let report: CacheReport
    try {
      report = await call<CacheReport>('Board.PreviousCache', clear)
    } finally {
      cacheStatus.value = ''
    }
    confirming.value = !clear && report.files > 0
    cacheStatus.value = report.files
      ? (clear ? '已清理 ' : '可清理 ') + cacheSize(report.bytes) + ' · ' + report.files + ' 个文件'
      : '没有可清理的旧缓存'
    if (report.skipped) cacheStatus.value += '，已跳过 ' + report.skipped + ' 个无法访问的项目'
  })
}

function show(paths: Location) {
  location.value = paths
  selected.value = paths?.pending || ''
  moving.value = !!selected.value
}
onMounted(async () => {
  try {
    show(await call<Location>('Board.WorkspaceDirectory'))
  } catch (e) {
    error.value = message(e)
  }
})
async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await action()
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
function choose() {
  return run(async () => {
    const folder = await call<string>('Board.PickWorkspaceDirectory')
    if (folder) {
      resetCache()
      selected.value = folder
      moving.value = true
    }
  })
}
function cancel() {
  return run(async () => {
    if (location.value?.pending) show(await call<Location>('Board.SetWorkspaceDirectory', ''))
    selected.value = ''
    moving.value = false
  })
}
function restart() {
  return run(async () => {
    if (!location.value?.pending) show(await call<Location>('Board.SetWorkspaceDirectory', selected.value))
    await call('Board.RestartForWorkspace')
  })
}
</script>

<template>
  <section v-if="location?.current" class="directory">
    <div class="row controls">
      <strong class="hint-title">
        {{ moving ? '当前目录' : '工作目录' }}
        <InfoHint
          label="工作目录"
          text="工作区资料、Skills、附件、默认任务、临时会话和备份保存在这里。WebView2 数据、CodePaw 管理的 Codex 运行缓存、图标和临时文件也跟随此目录。外部项目、应用配置和 Codex 会话历史保持原位。"
        />
      </strong>
      <button v-if="!moving" class="secondary ml" @click="choose"><FolderSync :size="15" />更改目录</button>
    </div>
    <div class="row path">
      <span>{{ location.current }}</span>
      <button
        class="icon"
        title="打开工作目录"
        aria-label="打开工作目录"
        @click="run(() => call('Board.OpenDataFolder', 'workspace'))"
      >
        <FolderOpen :size="16" />
      </button>
    </div>
    <template v-if="moving">
      <div class="destination">
        <strong>新工作目录</strong>
        <p>{{ selected }}</p>
      </div>
      <p v-if="location.pending" class="warning" role="status">下次启动时将迁移资料，重启前可以取消迁移。</p>
      <p class="warning">
        请先关闭其他 CodePaw
        窗口。重启后会复制工作区资料和界面偏好，缓存将在新目录重建。原目录保留一份副本，仍占用磁盘空间。
      </p>
      <p v-if="unsaved" role="alert">请先保存其他设置修改，再更改工作目录。</p>
      <p v-else-if="updating" role="alert">请等待更新或备份完成后再重启。</p>
      <div class="row controls">
        <button class="secondary" @click="cancel">{{ location.pending ? '取消迁移' : '取消更改' }}</button>
        <button class="primary" :disabled="unsaved || updating" @click="restart">
          <RotateCw :size="15" />重启并迁移
        </button>
      </div>
    </template>
    <template v-else>
      <p v-if="location.problem" class="red" role="alert">{{ location.problem }}</p>
      <details v-if="location.previous">
        <summary>原目录已保留</summary>
        <div class="row path">
          <span>{{ location.previous }}</span>
          <button
            class="icon"
            title="打开原工作目录"
            aria-label="打开原工作目录"
            @click="run(() => call('Board.OpenDataFolder', 'previous'))"
          >
            <FolderOpen :size="16" />
          </button>
        </div>
        <p v-if="!confirming" class="warning">原目录仍有工作区资料和浏览器本地数据，请勿整目录删除。</p>
        <template v-if="windows">
          <p v-if="cacheStatus" role="status">{{ cacheStatus }}</p>
          <template v-if="confirming">
            <p class="warning">仅删除旧 WebView2 缓存和 Codex 运行副本，保留工作区资料。清理无法撤销。</p>
            <div class="row controls">
              <button class="secondary" @click="resetCache">取消清理</button>
              <button class="secondary clear-cache" @click="inspectCache(true)">确认清理</button>
            </div>
          </template>
          <div v-else class="row controls">
            <button class="secondary" :disabled="busy" @click="inspectCache(false)">
              <Trash2 :size="15" />清理旧缓存
            </button>
            <InfoHint
              label="清理旧缓存"
              text="先检查大小，确认后清理原目录的网页和图形缓存、浏览器运行指标与 CodePaw 缓存的 Codex 运行组件。保留界面偏好、工作区资料和备份。"
            />
          </div>
        </template>
      </details>
    </template>
  </section>
  <p v-if="error" class="red" role="alert">{{ error }}</p>
</template>

<style scoped>
.directory {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  line-height: 1.6;
}
.controls {
  flex-wrap: wrap;
  gap: 8px;
}
details > * + * {
  margin-top: 8px;
}
details [role='status'] {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
strong {
  font-size: var(--type-ui);
}
.path,
details {
  color: var(--muted);
}
.path span,
.destination p,
details p {
  min-width: 0;
  user-select: text;
  overflow-wrap: anywhere;
}
.path .icon {
  flex: none;
}
.destination {
  border: 1px solid var(--edge);
  border-radius: var(--radius-panel);
  background: var(--field), var(--side);
  padding: 12px 14px;
  margin-block: 4px;
}
.destination p {
  color: var(--accent);
  margin-top: 5px;
}
.warning {
  color: var(--amber);
}
.clear-cache {
  color: var(--red);
}
summary {
  cursor: pointer;
}
summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
