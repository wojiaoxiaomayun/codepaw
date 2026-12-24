<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import { profileKeys, profileValue } from './profile'
import {
  Bell,
  Check,
  Clock3,
  CodeXml,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Globe,
  Info,
  LoaderCircle,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-vue-next'
import { appName, defaultsWarning, message, proxyBusy, toast } from './board'
import {
  accents,
  factoryDefaults,
  markdownThemes,
  maxGitFetchMinutes,
  proxyAddress,
  ProxyAddressError,
  savedDefaults,
  savedSettings,
  saveSettings,
  validGitFetchMinutes,
  type Preferences,
} from './defaults'
import { desktop, syncDesktop } from './icons'
import SessionOptions from './SessionOptions.vue'
import ProxySettings from './ProxySettings.vue'
import EditorSettings from './EditorSettings.vue'
import TimeZoneSettings from './TimeZoneSettings.vue'
import { setTimeZone, systemZone, timeZone } from './timeZone'
import { savedEditors, saveEditors, type ProjectEditor } from './editors'
import {
  appUpdateHint,
  appVersion,
  canUpdate,
  cancelCodexDownload,
  checkCodexUpdate,
  checkUpdate,
  codexStatus,
  codexUpdate,
  installCodexUpdate,
  installUpdate,
  openCodexStore,
  releasesUrl,
  restartForUpdate,
  update,
  updateHint,
} from './updates'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const props = defineProps<{ light: boolean; initialTab: 'session' | 'editors' | 'updates' }>()
const draft = defineModel<Preferences>({ required: true })
const intervalInput = ref<HTMLInputElement>()
const intervalText = ref(String(draft.value.gitFetchMinutes))
const intervalValid = computed(
  () => /^\d+$/.test(intervalText.value) && validGitFetchMinutes(Number(intervalText.value)),
)
const editorDraft = ref<ProjectEditor[]>()
const initialZone = ref(timeZone.value)
const initialSettings = profileValue(profileKeys.settings)
const zoneDraft = ref(initialZone.value)
const zoneChanged = computed(() => zoneDraft.value !== initialZone.value)
watch(timeZone, (zone) => {
  if (!zoneChanged.value) zoneDraft.value = initialZone.value = zone
})
const saving = ref(false)
const dirty = computed(
  () =>
    zoneChanged.value ||
    intervalText.value !== String(savedSettings.gitFetchMinutes) ||
    editorDraft.value !== undefined ||
    (Object.keys(savedSettings) as (keyof Preferences)[]).some((k) => draft.value[k] !== savedSettings[k]),
)
const tabs = [
  { id: 'session', label: '模型与权限', icon: Cpu },
  { id: 'appearance', label: '外观', icon: Palette },
  { id: 'time', label: '时间与时区', icon: Clock3 },
  { id: 'editors', label: '外部编辑器', icon: CodeXml },
  { id: 'git', label: 'Git 同步', icon: GitBranch },
  { id: 'proxy', label: '网络代理', icon: Globe },
  { id: 'window', label: '窗口与通知', icon: Bell },
  { id: 'updates', label: '关于与更新', icon: Info },
] as const
const windowOptions = [
  {
    key: 'closeToTray',
    label: '关闭窗口时收起到系统托盘',
    hint: '任务和待办队列会继续执行。点击托盘图标返回，右键可退出应用。',
  },
  {
    key: 'restoreSessions',
    label: '启动时恢复会话、布局和草稿',
    hint: '草稿和附件保存在本机，恢复后队列暂停。关闭并保存会清除恢复记录。',
  },
  {
    key: 'notifications',
    label: 'Windows 通知',
    hint: '任务完成、失败或等待处理时发送通知。',
  },
] as const
const active = ref<(typeof tabs)[number]['id']>(props.initialTab)
const proxy = ref<InstanceType<typeof ProxySettings>>()
const error = ref('')
onMounted(() => dialog.value?.showModal())
watch(
  () => [draft.value.proxyMode, draft.value.proxyAddress],
  () => (error.value = ''),
)

async function openReleases() {
  try {
    await call('Board.OpenReleases')
  } catch (e) {
    update.error = message(e)
  }
}

const backupStatus = ref('')
const backingUp = ref(false)
watch(
  () => dirty.value || saving.value || backingUp.value,
  (blocked) => (update.restartBlocked = blocked),
  { immediate: true, flush: 'sync' },
)
onUnmounted(() => (update.restartBlocked = false))

async function backupWorkspace() {
  if (backingUp.value) return
  backingUp.value = true
  backupStatus.value = ''
  try {
    const file = await call<string>('Board.BackupWorkspace')
    backupStatus.value = '数据库已备份到 ' + file + '。附件和任务目录请单独备份。'
  } catch (e) {
    backupStatus.value = '备份失败 · ' + message(e)
  } finally {
    backingUp.value = false
  }
}
async function openDataFolder(kind: 'workspace' | 'config') {
  try {
    await call('Board.OpenDataFolder', kind)
  } catch (e) {
    toast(message(e))
  }
}

function navigateTabs(event: KeyboardEvent) {
  const index = tabs.findIndex((tab) => tab.id === active.value)
  let target: number
  switch (event.key) {
    case 'ArrowUp':
      target = (index + tabs.length - 1) % tabs.length
      break
    case 'ArrowDown':
      target = (index + 1) % tabs.length
      break
    case 'Home':
      target = 0
      break
    case 'End':
      target = tabs.length - 1
      break
    default:
      return
  }
  event.preventDefault()
  active.value = tabs[target].id
  dialog.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target].focus()
}

function resetAll() {
  const defaults = factoryDefaults()
  draft.value = defaults
  intervalText.value = String(defaults.gitFetchMinutes)
  zoneDraft.value = systemZone
  editorDraft.value = savedEditors.value.length ? [] : undefined
  error.value = ''
}

async function save() {
  if (saving.value) return
  if (!intervalValid.value) {
    active.value = 'git'
    await nextTick()
    intervalInput.value?.focus()
    return
  }
  saving.value = true
  try {
    const previous = [savedSettings.proxyMode, savedSettings.proxyAddress]
    if (editorDraft.value || zoneChanged.value) proxyAddress(draft.value.proxyMode, draft.value.proxyAddress)
    if (editorDraft.value) {
      try {
        await saveEditors(editorDraft.value)
      } catch (e) {
        active.value = 'editors'
        throw e
      }
    }
    if (zoneChanged.value) {
      try {
        await setTimeZone(zoneDraft.value, initialZone.value)
        initialZone.value = zoneDraft.value
      } catch (e) {
        active.value = 'time'
        throw e
      }
    }
    await saveSettings({ ...draft.value, gitFetchMinutes: Number(intervalText.value) }, initialSettings)
    const changed = previous[0] !== savedSettings.proxyMode || previous[1] !== savedSettings.proxyAddress
    dialog.value?.close()
    toast(
      !changed
        ? '设置已保存'
        : proxyBusy.value
          ? '已保存，Codex 将在任务和审批结束后自动切换代理'
          : '已保存，正在重新连接 Codex',
    )
  } catch (e) {
    if (e instanceof ProxyAddressError) {
      active.value = 'proxy'
      nextTick(() => proxy.value?.focusAddress())
    }
    error.value = '设置保存失败 · ' + message(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="settings"
    aria-labelledby="settings-title"
    @click.self="!saving && dialog?.close()"
    @cancel="saving && $event.preventDefault()"
    @close="emit('close')"
  >
    <div class="settings-layout" :inert="saving">
      <div class="categories scroll">
        <h3 id="settings-title" class="row"><SlidersHorizontal class="accent" :size="18" />设置</h3>
        <div role="tablist" aria-label="设置分类" aria-orientation="vertical" @keydown="navigateTabs">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            :id="'tab-' + tab.id"
            role="tab"
            :aria-controls="'settings-' + tab.id"
            :aria-selected="active === tab.id"
            :tabindex="active === tab.id ? 0 : -1"
            @click="active = tab.id"
          >
            <component :is="tab.icon" :size="16" />
            {{ tab.label }}
            <span v-if="tab.id === 'updates' && updateHint" class="dot accent ml"></span>
          </button>
        </div>
      </div>

      <div
        v-show="active === 'session'"
        id="settings-session"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-session"
      >
        <h4>会话默认设置</h4>
        <p class="scope">用于新建和从历史打开的会话。已打开的会话保持原设置。</p>
        <SessionOptions
          form
          preferences
          v-model:model="draft.model"
          v-model:effort="draft.effort"
          v-model:access="draft.access"
        />
        <p
          v-if="
            defaultsWarning && draft.model === savedDefaults.model && draft.effort === savedDefaults.effort
          "
          class="warning"
        >
          {{ defaultsWarning }}
        </p>
        <p v-if="draft.access === 'full'" class="warning row">
          <ShieldAlert :size="16" />
          <span
            >默认启用完全访问后，Codex
            可读写项目外的文件、联网和执行命令，无需逐次审批。请仅在可信项目中使用。</span
          >
        </p>
      </div>

      <div
        v-show="active === 'appearance'"
        id="settings-appearance"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-appearance"
      >
        <h4 id="settings-interface">界面选项</h4>
        <div class="appearance-options" role="group" aria-labelledby="settings-interface">
          <div v-if="desktop.supported" class="row shortcut" aria-live="polite">
            <Monitor :size="16" />桌面快捷方式
            <span v-if="desktop.exists && !desktop.error" class="ml">
              {{
                desktop.busy
                  ? '正在同步桌面图标'
                  : draft.accent === savedSettings.accent
                    ? '桌面图标已同步'
                    : '保存后同步桌面图标'
              }}
            </span>
            <button
              v-else
              class="plain ml accent"
              :disabled="desktop.busy"
              :title="`使用已保存的主题色创建 ${appName} 快捷方式`"
              @click="syncDesktop(light, true)"
            >
              {{ desktop.busy ? '正在同步桌面图标' : '创建桌面快捷方式' }}
            </button>
            <p v-if="desktop.error" class="red" role="alert">{{ desktop.error }}</p>
          </div>
          <label class="preference row">
            <Sparkles :size="16" />输入框炫光
            <span id="glow-hint" class="ml">聚焦时沿边框显示流光</span>
            <input
              type="checkbox"
              class="ui-switch"
              role="switch"
              v-model="draft.composerGlow"
              aria-label="输入框炫光"
              aria-describedby="glow-hint"
            />
          </label>
        </div>
        <div class="row accent-heading">
          <h4 id="settings-accent">主题色</h4>
          <p class="scope">选择颜色即可预览界面和图标配色</p>
        </div>
        <div class="swatches" role="radiogroup" aria-labelledby="settings-accent">
          <label
            v-for="(color, id) in accents"
            :key="id"
            :style="{ '--tint': light ? color.light : color.dark }"
          >
            <input type="radio" name="accent" :value="id" v-model="draft.accent" />
            <span class="sample"><Check v-if="draft.accent === id" :size="15" /></span>
            {{ color.label }}
          </label>
        </div>
        <section class="md-settings" aria-labelledby="settings-markdown">
          <div class="row">
            <h4 id="settings-markdown">Markdown 渲染主题</h4>
            <div class="segments" role="group" aria-labelledby="settings-markdown">
              <button
                v-for="(label, id) in markdownThemes"
                :key="id"
                :aria-pressed="draft.markdownTheme === id"
                :class="{ chosen: draft.markdownTheme === id }"
                @click="draft.markdownTheme = id"
              >
                {{ label }}
              </button>
            </div>
          </div>
          <p class="scope">用于 AI 回复和 Markdown 文件预览。</p>
          <div class="markdown md-sample">
            <div class="md-table">
              <div class="md-table-scroll scroll">
                <table aria-label="Markdown 表格示例">
                  <thead>
                    <tr>
                      <th>功能</th>
                      <th>快捷键</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>搜索</td>
                      <td><code>Ctrl + F</code></td>
                      <td>查找文件内容</td>
                    </tr>
                    <tr>
                      <td>定位</td>
                      <td><code>Ctrl + G</code></td>
                      <td>跳转到指定行</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div
        v-show="active === 'time'"
        id="settings-time"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-time"
      >
        <h4>全局时区</h4>
        <TimeZoneSettings v-if="active === 'time'" v-model="zoneDraft" @update:model-value="error = ''" />
      </div>

      <div
        v-show="active === 'editors'"
        id="settings-editors"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-editors"
      >
        <h4>外部编辑器</h4>
        <p class="scope">选择编辑器的 .exe 文件或桌面快捷方式（.lnk）。点击名称可修改菜单中的显示名。</p>
        <EditorSettings v-model="editorDraft" @update:model-value="error = ''" />
      </div>

      <div
        v-show="active === 'git'"
        id="settings-git"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-git"
      >
        <h4>Git 同步</h4>
        <p class="scope">所有仓库共用此间隔。自动获取远程更新时不会合并或推送代码。</p>
        <label class="fetch-interval row">
          自动获取间隔
          <span class="minute-field row" :class="{ invalid: !intervalValid }">
            <input
              ref="intervalInput"
              v-model.trim="intervalText"
              inputmode="numeric"
              autocomplete="off"
              :aria-invalid="!intervalValid"
              aria-describedby="git-interval-hint"
            />
            <span aria-hidden="true">分钟</span>
          </span>
        </label>
        <div class="fetch-presets row" role="group" aria-label="常用间隔">
          <button
            v-for="minutes in [2, 5, 10, 30, 60]"
            :key="minutes"
            type="button"
            :aria-pressed="intervalValid && Number(intervalText) === minutes"
            @click="intervalText = String(minutes)"
          >
            {{ minutes }} 分钟
          </button>
        </div>
        <p id="git-interval-hint" class="scope" :class="{ red: !intervalValid }" aria-live="polite">
          {{ intervalValid ? '可输入' : '请输入' }} 1 至 {{ maxGitFetchMinutes }} 之间的整数。
        </p>
        <div class="fetch-notes">
          <p class="row"><Clock3 :size="16" />离开 Git 页后暂停自动获取。返回时若已到期，会补查一次。</p>
          <p class="row"><RefreshCw :size="16" />手动刷新和推送前的检查不受间隔限制。</p>
        </div>
      </div>

      <div
        v-show="active === 'proxy'"
        id="settings-proxy"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-proxy"
      >
        <h4>网络代理</h4>
        <p class="scope">保存后用于 Codex 和应用更新。测试连接会使用当前填写的配置。</p>
        <ProxySettings ref="proxy" v-model:mode="draft.proxyMode" v-model:address="draft.proxyAddress" />
      </div>

      <div
        v-show="active === 'window'"
        id="settings-window"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-window"
      >
        <h4>窗口与通知</h4>
        <label v-for="option in windowOptions" :key="option.key" class="preference">
          {{ option.label }}
          <input
            type="checkbox"
            class="ui-switch"
            role="switch"
            v-model="draft[option.key]"
            :aria-label="option.label"
            :aria-describedby="option.key + '-hint'"
          />
          <span :id="option.key + '-hint'">{{ option.hint }}</span>
        </label>
      </div>

      <div
        v-show="active === 'updates'"
        id="settings-updates"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-updates"
      >
        <h4>关于与更新</h4>
        <div class="row version-info">
          <img src="/codepaw.png" width="44" height="44" alt="" />
          <div>
            <strong>{{ appName }}</strong>
            <p class="subtle">v{{ appVersion }} · Windows x64</p>
          </div>
          <button v-if="canUpdate" class="plain ml" :title="releasesUrl" @click="openReleases">
            GitHub 发布页 <ExternalLink :size="13" />
          </button>
        </div>
        <label class="preference">
          自动更新
          <input
            type="checkbox"
            class="ui-switch"
            role="switch"
            v-model="draft.autoUpdate"
            aria-label="自动更新"
            aria-describedby="update-hint"
          />
          <span id="update-hint">启动时和每隔 6 小时检查 GitHub，自动下载并校验 CodePaw 新版。</span>
        </label>
        <div v-if="canUpdate" class="row update-actions">
          <span role="status">
            {{
              update.busy === 'checking'
                ? '正在检查更新…'
                : update.busy === 'downloading'
                  ? '正在下载并校验 v' + update.latest + '…'
                  : appUpdateHint || (update.checked ? '已是最新版本' : '从 GitHub 获取最新正式版')
            }}
          </span>
          <button v-if="update.busy" class="secondary ml" disabled>
            <LoaderCircle class="spin" :size="14" />请稍候
          </button>
          <button
            v-else-if="update.ready"
            class="primary ml"
            :disabled="update.restartBlocked || codexUpdate.busy === 'downloading' || codexUpdate.busy === 'installing'"
            @click="restartForUpdate"
          >
            立即重启
          </button>
          <template v-else>
            <button class="secondary ml" @click="checkUpdate()">检查更新</button>
            <button v-if="update.latest" class="primary" @click="installUpdate">
              <Download :size="14" />下载更新
            </button>
          </template>
        </div>
        <p v-else class="scope">请在 Windows 桌面版中检查更新。</p>
        <p v-if="update.error" class="red" role="alert">{{ update.error }}</p>
        <section v-if="canUpdate" class="codex-updates" aria-label="Codex 桌面版">
          <div class="row codex-heading">
            <strong>Codex 桌面版</strong>
            <span v-if="codexUpdate.release?.current">{{ codexUpdate.release.current }}</span>
            <label class="row ml">
              自动检查
              <input
                v-model="draft.checkCodex"
                type="checkbox"
                class="ui-switch"
                role="switch"
                aria-label="自动检查 Codex 更新"
                aria-describedby="codex-hint"
              />
            </label>
          </div>
          <p id="codex-hint">启动时和每隔 6 小时检查一次，仅提醒。手动更新成功后自动重启 CodePaw，不启动 ChatGPT。</p>
          <div class="row codex-actions">
            <span role="status">{{ codexStatus }}</span>
            <div class="row ml">
              <button v-if="codexUpdate.busy === 'downloading'" class="secondary" @click="cancelCodexDownload">
                取消下载
              </button>
              <button v-else-if="codexUpdate.busy" class="secondary" disabled>
                <LoaderCircle class="spin" :size="14" />请稍候
              </button>
              <button
                v-else-if="codexUpdate.ready && !update.ready"
                class="primary"
                :disabled="update.restartBlocked || update.busy === 'downloading'"
                @click="restartForUpdate"
              >
                重启 CodePaw
              </button>
              <template v-else-if="!codexUpdate.ready">
                <button class="secondary" @click="checkCodexUpdate">检查 Codex</button>
                <button
                  v-if="codexUpdate.release?.latest"
                  class="primary"
                  :disabled="proxyBusy"
                  @click="installCodexUpdate"
                >
                  <Download :size="14" />更新 Codex
                </button>
              </template>
            </div>
          </div>
          <p v-if="!codexUpdate.busy && codexUpdate.release?.latest && proxyBusy">
            请等待任务和审批结束后再更新。
          </p>
          <p v-if="codexUpdate.error" class="red" role="alert">{{ codexUpdate.error }}</p>
          <button
            v-if="codexUpdate.error || codexUpdate.release?.current === ''"
            class="plain"
            @click="openCodexStore"
          >
            打开 Microsoft Store <ExternalLink :size="13" />
          </button>
        </section>
        <p v-if="(update.ready || codexUpdate.ready) && dirty" class="scope">重启前请先保存或取消设置修改。</p>
        <div v-if="canUpdate" class="row data-folders">
          <div>
            用户数据
            <p>按 Windows 用户保存，卸载后保留。</p>
          </div>
          <button class="plain ml" title="只备份 SQLite 记录，附件和任务目录需单独保存" :disabled="backingUp" @click="backupWorkspace">
            {{ backingUp ? '正在备份' : '备份数据库' }}
          </button>
          <button class="plain" title="项目、设置、工作区和待办" @click="openDataFolder('workspace')">
            <FolderOpen :size="14" />工作区目录
          </button>
          <button class="plain" title="外部编辑器配置和窗口状态" @click="openDataFolder('config')">
            <FolderOpen :size="14" />配置目录
          </button>
        </div>
        <p v-if="backupStatus" role="status" style="overflow-wrap: anywhere">{{ backupStatus }}</p>
      </div>

      <p v-if="error" role="alert" class="red save-error">{{ error }}</p>
      <div class="row dialog-actions">
        <button class="plain" @click="resetAll"><RotateCcw :size="14" />全部恢复默认</button>
        <button class="secondary ml" @click="dialog?.close()">取消</button>
        <button class="primary" @click="save">保存设置</button>
      </div>
      <button class="icon close" title="关闭" aria-label="关闭设置" @click="dialog?.close()"><X /></button>
    </div>
  </dialog>
</template>

<style scoped>
.settings {
  width: min(708px, 100vw - 24px);
  max-height: calc(100dvh - 24px);
  overflow: hidden;
}
.settings::backdrop {
  background: #09051970;
  backdrop-filter: blur(5px);
}
.settings-layout {
  display: grid;
  grid-template-columns: 162px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  height: min(560px, 100dvh - 28px);
}
.categories {
  background: var(--field), var(--side);
  border-right: 1px solid var(--border);
  padding: 22px 12px;
}
h3 {
  padding-left: 12px;
  margin-bottom: 22px;
}
[role='tab'] {
  justify-content: flex-start;
  gap: 10px;
  color: var(--normal);
  font-size: 13px;
  width: 100%;
  padding: 10px 12px;
  margin-bottom: 4px;
}
[role='tab'] svg,
.appearance-options svg {
  color: var(--muted);
}
button[role='tab'][aria-selected='true'] {
  background: var(--selected);
  color: var(--accent);
  font-weight: 600;
}
[role='tab'][aria-selected='true'] svg {
  color: var(--accent);
}
.close {
  position: absolute;
  right: 15px;
  top: 18px;
  background: var(--surface);
}
.panel {
  padding: 22px 26px;
}
h4 {
  margin: 0 24px 6px 0;
  font-size: 16px;
  font-weight: 600;
}
.scope,
.warning,
.red,
.preference span,
.shortcut span {
  font-size: 12.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.scope,
.preference span,
.shortcut span {
  color: var(--muted);
}
.scope {
  margin-bottom: 19px;
}
.fetch-interval {
  flex-wrap: wrap;
  justify-content: space-between;
  font-size: 14px;
  font-weight: 550;
}
.minute-field {
  padding: 8px 12px;
  border: 1px solid var(--edge);
  border-radius: 9px;
  background: var(--side);
  color: var(--muted);
  font-size: 13px;
  font-weight: 400;
  cursor: text;
}
.minute-field:focus-within {
  border-color: var(--accent);
}
.minute-field.invalid {
  border-color: var(--red);
}
.scope.red {
  color: var(--red);
}
.minute-field input {
  width: 54px;
  text-align: right;
  color: var(--text);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
.fetch-presets {
  flex-wrap: wrap;
  margin: 16px 0 10px;
}
.fetch-presets button {
  background: var(--raised);
  border: 1px solid transparent;
  padding: 7px 12px;
  font-size: 13px;
  color: var(--normal);
}
.fetch-presets button:hover {
  background: var(--hover);
}
.fetch-presets button[aria-pressed='true'] {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--selected);
}
.fetch-notes {
  display: grid;
  gap: 12px;
  padding-top: 18px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 13px;
  line-height: 1.65;
}
.fetch-notes p {
  align-items: flex-start;
}
.fetch-notes svg {
  margin-top: 3px;
}
.data-folders,
.version-info,
.update-actions {
  flex-wrap: wrap;
  font-size: 13px;
  padding: 16px 0;
}
.version-info {
  gap: 14px;
  border-bottom: 1px solid var(--border);
}
.version-info strong {
  font-size: 15px;
}
.data-folders p,
.version-info p {
  color: var(--muted);
  font-size: 12px;
  margin-top: 3px;
}
.data-folders,
.update-actions {
  border-top: 1px solid var(--border);
  color: var(--normal);
}
.data-folders {
  padding-block: 12px 0;
}
#settings-updates .preference,
.version-info,
.update-actions {
  padding-block: 10px;
}
.codex-updates {
  display: grid;
  gap: 8px;
  border-top: 1px solid var(--border);
  padding: 14px 0;
  color: var(--normal);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.codex-heading,
.codex-actions,
.codex-actions .row {
  flex-wrap: wrap;
}
.codex-heading strong {
  color: var(--text);
  font-size: 15px;
}
.codex-heading label {
  cursor: pointer;
}
.codex-heading span,
.codex-updates p:not(.red) {
  font-size: 12.5px;
  color: var(--muted);
}
.codex-updates > .plain {
  justify-self: start;
}
[role='tab'] .dot {
  background: var(--accent);
}
:deep(.form-row) {
  padding: 10px 0;
}
.warning {
  margin-top: 8px;
  padding: 10px 12px;
  align-items: flex-start;
  color: var(--amber);
  background: color-mix(in srgb, var(--amber) 8%, transparent);
  border-radius: 9px;
}
.warning svg {
  margin-top: 2px;
}
.swatches {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin: 8px 0 16px;
}
.swatches label {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 7px 0;
  border-radius: 9px;
  border: 1px solid var(--border);
  color: var(--normal);
  font-size: 13px;
  cursor: pointer;
}
.swatches label:hover {
  background: var(--hover);
}
.swatches label:has(:checked) {
  border-color: var(--tint);
  background: var(--highlight);
  color: var(--text);
  font-weight: 600;
}
.swatches input {
  position: absolute;
  inset: 0;
  margin: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
  opacity: 0;
}
.swatches label:has(:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.sample {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--tint);
  color: var(--ink);
}
.sample svg {
  stroke-width: 3;
}
.appearance-options {
  margin: 10px 0 16px;
  padding-inline: 14px;
  background: color-mix(in srgb, var(--raised) 55%, var(--surface));
  border: 1px solid var(--border);
  border-radius: 12px;
}
.appearance-options > .row {
  display: flex;
  min-height: 48px;
  gap: 4px 10px;
  padding-block: 8px;
  flex-wrap: wrap;
  font-size: 13px;
}
.appearance-options > .row + .row {
  border-top: 1px solid var(--border);
}
.shortcut .red {
  flex-basis: 100%;
}
.accent-heading,
.md-settings > .row {
  justify-content: space-between;
  flex-wrap: wrap;
}
.accent-heading h4,
.accent-heading .scope,
.md-settings h4 {
  margin: 0;
}
.md-settings .scope {
  margin: 2px 0 10px;
}
.md-settings .segments button {
  font-size: 12.5px;
  padding: 4px 11px;
}
.md-sample {
  font-size: 13px;
}
.md-sample :is(th, td) {
  padding: 6px 12px;
}
.preference {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 4px 16px;
  font-size: 13px;
  padding: 16px 0;
  cursor: pointer;
}
.preference + .preference {
  margin-top: var(--item-gap);
  border-top: 1px solid var(--border);
}
.preference input {
  grid-area: 1 / 2 / 3;
  align-self: center;
}
.save-error,
.dialog-actions {
  grid-column: 1 / -1;
}
.save-error {
  padding: 8px 20px;
  border-top: 1px solid var(--border);
}
.dialog-actions {
  padding: 14px 20px;
}
@media (max-width: 640px) {
  .settings-layout {
    grid-template-columns: 98px minmax(0, 1fr);
  }
  .categories {
    padding-inline: 6px;
  }
  h3 {
    padding-left: 8px;
  }
  [role='tab'] {
    justify-content: center;
    font-size: 12px;
  }
  [role='tab'] svg {
    display: none;
  }
  .panel {
    padding-inline: 15px;
  }
  .swatches {
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
  }
  .swatches label {
    padding-block: 8px;
  }
  .dialog-actions {
    padding: 10px;
  }
  .dialog-actions button {
    padding-inline: 8px;
  }
}
@media (max-width: 500px) {
  .appearance-options .preference input {
    margin-left: auto;
  }
  #glow-hint {
    order: 1;
    flex-basis: 100%;
    padding-left: 26px;
  }
}
</style>
