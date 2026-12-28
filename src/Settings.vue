<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import { profileKeys, profileValue } from './profile'
import {
  Archive,
  Bell,
  Check,
  Clock3,
  CodeXml,
  Cpu,
  Download,
  FileSymlink,
  FolderOpen,
  GitBranch,
  Globe,
  Info,
  LoaderCircle,
  Monitor,
  Palette,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-vue-next'
import { appName, defaultsWarning, message, predictionDefaults, proxyBusy, toast } from './board'
import {
  accents,
  factoryDefaults,
  markdownThemes,
  motionModes,
  maxGitFetchMinutes,
  predictionCounts,
  radiusStyles,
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
import InfoHint from './InfoHint.vue'
import SettingSwitch from './SettingSwitch.vue'
import UpdateSection from './UpdateSection.vue'
import ChoiceMenu from './ChoiceMenu.vue'
import ProxySettings from './ProxySettings.vue'
import EditorSettings from './EditorSettings.vue'
import FileRuleSettings from './FileRuleSettings.vue'
import { defaultFileRules, rulesVersion, saveFileRules, type FileRule } from './fileRules'
import TimeZoneSettings from './TimeZoneSettings.vue'
import LibraryBackup from './LibraryBackup.vue'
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
  restartDisabled,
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
const rulesDraft = ref<FileRule[]>()
let initialRules = rulesVersion.value
watch(rulesVersion, (value) => {
  if (!rulesDraft.value) initialRules = value
})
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
    rulesDraft.value !== undefined ||
    (Object.keys(savedSettings) as (keyof Preferences)[]).some((k) => draft.value[k] !== savedSettings[k]),
)
const tabs = [
  { id: 'session', label: '模型与权限', icon: Cpu },
  { id: 'prediction', label: '预测设置', icon: Sparkles },
  { id: 'appearance', label: '外观', icon: Palette },
  { id: 'time', label: '时间与时区', icon: Clock3 },
  { id: 'editors', label: '外部编辑器', icon: CodeXml },
  { id: 'files', label: '文件打开规则', icon: FileSymlink },
  { id: 'git', label: 'Git 同步', icon: GitBranch },
  { id: 'proxy', label: '网络代理', icon: Globe },
  { id: 'window', label: '窗口与通知', icon: Bell },
  { id: 'backup', label: '备份与迁移', icon: Archive },
  { id: 'updates', label: '关于与更新', icon: Info },
] as const
const countOptions = predictionCounts.map((count) => ({ value: String(count), label: count + ' 条' }))
const motionOptions = Object.entries(motionModes).map(([value, label]) => ({ value, label }))
const gitMessageModes = [
  { value: 'standard', label: '普通接口', hint: '使用会话默认模型生成提交说明。' },
  { value: 'sample', label: '预测接口', hint: '使用独立预测模型和推理强度，失败时不自动切换。' },
]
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
const appStatus = computed(() => {
  if (!canUpdate) return '请在 Windows 桌面版中检查更新。'
  if (update.busy === 'checking') return '正在检查更新…'
  if (update.busy === 'downloading') return '正在下载并校验 v' + update.latest + '…'
  return appUpdateHint.value || (update.checked ? '已是最新版本' : '从 GitHub 获取最新正式版')
})
const error = ref('')
onMounted(() => dialog.value?.showModal())
// The native close event is queued. Discard appearance previews immediately
// so a quick Ctrl+, can't reopen the dialog with the previous draft.
function closeSettings() {
  dialog.value?.close()
  emit('close')
}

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
const transferring = ref(false)
watch(
  () => dirty.value || saving.value || backingUp.value || transferring.value,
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
  rulesDraft.value = initialRules ? defaultFileRules : undefined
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
    if (editorDraft.value || zoneChanged.value || rulesDraft.value)
      proxyAddress(draft.value.proxyMode, draft.value.proxyAddress)
    if (rulesDraft.value) {
      try {
        await saveFileRules(rulesDraft.value, initialRules)
        initialRules = rulesVersion.value
        rulesDraft.value = undefined
      } catch (e) {
        active.value = 'files'
        throw e
      }
    }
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
    closeSettings()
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
    @click.self="!saving && !transferring && closeSettings()"
    @cancel.prevent="!saving && !transferring && closeSettings()"
  >
    <div class="settings-layout" :inert="saving || transferring">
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
        <h4 class="hint-title">
          会话默认设置
          <InfoHint label="会话默认设置" text="用于新建任务、新建会话和从历史打开的会话。已保存的任务和已打开的会话保留原设置。" />
        </h4>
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
        v-show="active === 'prediction'"
        id="settings-prediction"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-prediction"
      >
        <h4>输入框推荐</h4>
        <SettingSwitch
          v-model="draft.autoPredict"
          label="自动预测下一条消息"
          hint="回复结束且输入框为空时显示建议。按 Tab 填入，按 Esc 忽略。"
        />
        <div class="form-row row prediction-count">
          <span class="hint-title">
            手动预测条数
            <InfoHint
              label="手动预测条数"
              text="点击输入框下方的「预测」，选择一条插入草稿。关闭自动预测后仍可使用。"
            />
          </span>
          <ChoiceMenu
            form
            kind="field"
            label="手动预测条数"
            :options="countOptions"
            :value="String(draft.predictionCount)"
            @change="draft.predictionCount = Number($event)"
          />
        </div>
        <h4 class="hint-title prediction-heading">
          预测接口
          <InfoHint label="预测接口" text="自动推荐、手动预测、提示词优化和 Git 预测共用以下设置。" />
        </h4>
        <SessionOptions
          v-if="active === 'prediction'"
          form
          preferences
          prediction
          v-model:model="draft.predictionModel"
          v-model:effort="draft.predictionEffort"
        />
        <p
          v-if="
            active === 'prediction' &&
            draft.predictionModel === savedSettings.predictionModel &&
            draft.predictionEffort === savedSettings.predictionEffort &&
            ((draft.predictionModel && draft.predictionModel !== predictionDefaults.model) ||
              (draft.predictionEffort && draft.predictionEffort !== predictionDefaults.effort))
          "
          class="warning"
        >
          当前模型或推理强度不可用，预测时将使用可用的默认设置。
        </p>
      </div>

      <div
        v-show="active === 'appearance'"
        id="settings-appearance"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-appearance"
      >
        <div class="row motion-mode">
          <div class="hint-title">
            <h4>界面动效</h4>
            <InfoHint
              label="界面动效"
              text="控制主题扩散、侧栏切换、会话缩放和图片生成等动画。始终开启时忽略系统的减少动画设置。输入框炫光由下方开关单独控制。"
            />
          </div>
          <ChoiceMenu
            form
            kind="field"
            label="界面动效"
            :options="motionOptions"
            :value="draft.motionMode"
            @change="draft.motionMode = $event as Preferences['motionMode']"
          />
        </div>
        <div class="appearance-options" role="group" aria-label="界面选项">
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
          <SettingSwitch v-model="draft.composerGlow" label="输入框炫光" hint="聚焦输入框时沿边框显示流光。">
            <Sparkles :size="16" />
          </SettingSwitch>
        </div>
        <div class="row appearance-heading">
          <h4 id="settings-accent">主题色</h4>
          <InfoHint label="主题色" text="选择颜色即可预览界面和图标配色。" />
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
        <div class="row appearance-heading">
          <h4 id="settings-radius">圆角风格</h4>
          <InfoHint label="圆角风格" text="经典保留原有圆角。切换时可实时预览，开关、状态圆点和发送按钮保持原形。" />
        </div>
        <div class="radius-options" role="radiogroup" aria-labelledby="settings-radius">
          <label v-for="(label, id) in radiusStyles" :key="id" :data-radius="id">
            <input type="radio" name="radius" :value="id" v-model="draft.radius" />
            <span aria-hidden="true"><Check v-if="draft.radius === id" :size="13" /></span>
            {{ label }}
          </label>
        </div>
        <section class="md-settings" aria-labelledby="settings-markdown">
          <div class="row">
            <div class="hint-title">
              <h4 id="settings-markdown">Markdown 渲染主题</h4>
              <InfoHint label="Markdown 渲染主题" text="用于 AI 回复和 Markdown 文件预览。" />
            </div>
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
        <h4 class="hint-title">
          全局时区
          <InfoHint
            label="全局时区"
            text="所有窗口的时间显示、日期筛选和任务计划共用这个时区。切换后，每天、工作日和每周任务仍按当地的原定钟点执行。单次和间隔任务的执行时刻保持不变。"
          />
        </h4>
        <TimeZoneSettings v-if="active === 'time'" v-model="zoneDraft" @update:model-value="error = ''" />
      </div>

      <div
        v-show="active === 'editors'"
        id="settings-editors"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-editors"
      >
        <h4 class="hint-title">
          外部编辑器
          <InfoHint
            label="外部编辑器"
            text="选择编辑器的 .exe 文件或桌面快捷方式（.lnk）。点击名称可修改菜单中的显示名。"
          />
        </h4>
        <EditorSettings v-model="editorDraft" @update:model-value="error = ''" />
      </div>

      <div
        v-show="active === 'files'"
        id="settings-files"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-files"
      >
        <h4 class="hint-title">
          文件打开规则
          <InfoHint
            label="文件打开规则"
            text="对所有项目的文件变更、回复中的本地文件和任务产出生效。打开方式与是否保留查看变更可分别设置。右键文件可临时选择应用或单独设置该扩展名。"
          />
        </h4>
        <FileRuleSettings v-model="rulesDraft" @update:model-value="error = ''" />
      </div>

      <div
        v-show="active === 'git'"
        id="settings-git"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-git"
      >
        <h4>Git 同步</h4>
        <div class="fetch-interval row">
          <div class="hint-title">
            <label for="git-interval">自动获取间隔</label>
            <InfoHint
              label="自动获取间隔"
              description-id="git-interval-hint"
              :text="`所有仓库共用，范围为 1 至 ${maxGitFetchMinutes} 分钟。自动获取不会合并或推送代码。离开 Git 页后暂停，返回时若已到期会补查一次。手动刷新和推送前的检查不受间隔限制。`"
            />
          </div>
          <span class="minute-field row" :class="{ invalid: !intervalValid }">
            <input
              id="git-interval"
              ref="intervalInput"
              v-model.trim="intervalText"
              inputmode="numeric"
              autocomplete="off"
              :aria-invalid="!intervalValid"
              :aria-describedby="intervalValid ? 'git-interval-hint' : 'git-interval-error'"
            />
            <span aria-hidden="true">分钟</span>
          </span>
        </div>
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
        <p v-if="!intervalValid" id="git-interval-error" class="red" role="alert">
          请输入 1 至 {{ maxGitFetchMinutes }} 之间的整数。
        </p>
        <div class="form-row row git-message-mode">
          <span class="hint-title">
            提交说明生成方式
            <InfoHint
              label="提交说明生成方式"
              text="普通接口使用会话默认模型。预测接口使用「预测设置」中的模型和推理强度，需要支持采样的 Codex 版本，额度以服务端为准。"
            />
          </span>
          <ChoiceMenu
            form
            kind="field"
            label="提交说明生成方式"
            :options="gitMessageModes"
            :value="draft.gitMessageMode"
            @change="draft.gitMessageMode = $event === 'sample' ? 'sample' : 'standard'"
          />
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
        <SettingSwitch
          v-for="option in windowOptions"
          :key="option.key"
          v-model="draft[option.key]"
          :label="option.label"
          :hint="option.hint"
        />
        <p v-if="savedSettings.restoreSessions && !draft.restoreSessions" class="warning" role="alert">
          保存后将清除会话、布局和草稿的恢复记录。
        </p>
      </div>

      <div
        v-show="active === 'backup'"
        id="settings-backup"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-backup"
      >
        <LibraryBackup
          v-if="active === 'backup'"
          v-model:busy="transferring"
          :unsaved="dirty"
          :updating="!!update.busy || !!codexUpdate.busy || backingUp"
        />
      </div>

      <div
        v-show="active === 'updates'"
        id="settings-updates"
        class="panel scroll"
        role="tabpanel"
        aria-labelledby="tab-updates"
      >
        <h4>关于与更新</h4>
        <UpdateSection
          class="app-updates"
          v-model="draft.autoUpdate"
          :name="appName"
          icon="/codepaw.png"
          :version="appVersion"
          :link="canUpdate ? 'GitHub 发布页' : undefined"
          :link-title="releasesUrl"
          switch-label="自动更新"
          hint="启动时和每隔 6 小时检查 GitHub，自动下载并校验 CodePaw 新版。"
          :status="appStatus"
          @open="openReleases"
        >
          <template v-if="canUpdate" #actions>
            <button v-if="update.busy" class="secondary" disabled>
              <LoaderCircle class="spin" :size="14" />请稍候
            </button>
            <button v-else-if="update.ready" class="primary" :disabled="restartDisabled" @click="restartForUpdate">
              立即重启
            </button>
            <template v-else>
              <button class="secondary" @click="checkUpdate()">检查更新</button>
              <button v-if="update.latest" class="primary" @click="installUpdate">
                <Download :size="14" />下载更新
              </button>
            </template>
          </template>
          <p v-if="update.error" class="red" role="alert">{{ update.error }}</p>
        </UpdateSection>
        <UpdateSection
          v-if="canUpdate"
          class="codex-updates"
          v-model="draft.checkCodex"
          name="Codex 桌面版"
          :icon="light ? '/codex-desktop-light.png' : '/codex-desktop.png'"
          :version="codexUpdate.release?.current"
          link="Microsoft Store"
          link-name="打开 Microsoft Store"
          switch-label="自动检查"
          switch-name="自动检查 Codex 更新"
          hint="启动时和每隔 6 小时检查一次，仅提醒。手动更新成功后自动重启 CodePaw，不启动 ChatGPT。"
          :status="codexStatus"
          @open="openCodexStore"
        >
          <template #actions>
            <button v-if="codexUpdate.busy === 'downloading'" class="secondary" @click="cancelCodexDownload">
              取消下载
            </button>
            <button v-else-if="codexUpdate.busy" class="secondary" disabled>
              <LoaderCircle class="spin" :size="14" />请稍候
            </button>
            <button
              v-else-if="codexUpdate.ready && !update.ready"
              class="primary"
              :disabled="restartDisabled"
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
          </template>
          <p v-if="codexUpdate.release?.latest && !codexUpdate.ready">
            更新成功后自动重启 CodePaw，不启动 ChatGPT。
          </p>
          <p v-if="!codexUpdate.busy && codexUpdate.release?.latest && proxyBusy">
            请等待任务和审批结束后再更新。
          </p>
          <p v-if="codexUpdate.error" class="red" role="alert">{{ codexUpdate.error }}</p>
        </UpdateSection>
        <p v-if="(update.ready || codexUpdate.ready) && dirty" class="scope">
          重启前请先保存或取消设置修改。
        </p>
        <div v-if="canUpdate" class="row data-folders">
          <div class="hint-title">
            用户数据
            <InfoHint label="用户数据" text="按 Windows 用户保存，卸载后保留。" />
          </div>
          <div class="row ml data-actions">
            <button
              class="plain"
              title="只备份 SQLite 记录，附件和任务目录需单独保存"
              :disabled="backingUp"
              @click="backupWorkspace"
            >
              {{ backingUp ? '正在备份' : '备份数据库' }}
            </button>
            <button class="plain" title="项目、设置、工作区和待办" @click="openDataFolder('workspace')">
              <FolderOpen :size="14" />工作区目录
            </button>
            <button class="plain" title="外部编辑器配置和窗口状态" @click="openDataFolder('config')">
              <FolderOpen :size="14" />配置目录
            </button>
          </div>
        </div>
        <p v-if="backupStatus" role="status" style="overflow-wrap: anywhere">{{ backupStatus }}</p>
      </div>

      <p v-if="error" role="alert" class="red save-error">{{ error }}</p>
      <div v-if="active === 'backup' && !dirty" class="row dialog-actions">
        <button class="secondary ml" @click="closeSettings">关闭</button>
      </div>
      <div v-else class="row dialog-actions">
        <button class="plain" @click="resetAll"><RotateCcw :size="14" />全部恢复默认</button>
        <button class="secondary ml" @click="closeSettings">取消</button>
        <button class="primary" @click="save">保存设置</button>
      </div>
      <button class="icon close" title="关闭" aria-label="关闭设置" @click="closeSettings"><X /></button>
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
  margin-bottom: 16px;
}
[role='tab'] {
  justify-content: flex-start;
  gap: 10px;
  color: var(--normal);
  font-size: var(--type-ui);
  font-weight: 500;
  line-height: 1.4;
  width: 100%;
  padding: 6px 12px;
  margin-bottom: 4px;
}
[role='tab'] svg,
.appearance-options svg {
  color: var(--muted);
}
button[role='tab'][aria-selected='true'] {
  background: var(--selected);
  color: var(--accent);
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
#settings-files {
  display: flex;
  flex-direction: column;
  padding-bottom: 10px;
  min-width: 0;
}
#settings-files h4 {
  flex: none;
  margin-right: 36px;
  margin-bottom: 8px;
}
h4 {
  margin: 0 24px 12px 0;
  font-size: var(--type-section);
  font-weight: 600;
  line-height: 1.35;
  text-wrap: balance;
}
.scope,
.warning,
.red,
.shortcut span {
  font-size: var(--type-label);
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.scope,
.shortcut span {
  color: var(--muted);
}
.scope {
  margin-bottom: 19px;
}
.fetch-interval {
  padding-top: 8px;
  flex-wrap: wrap;
  justify-content: space-between;
  font-size: 14px;
  font-weight: 550;
}
.minute-field {
  padding: 8px 12px;
  border: 1px solid var(--edge);
  border-radius: var(--radius-field);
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
.data-folders {
  flex-wrap: wrap;
  font-size: 13px;
  border-top: 1px solid var(--border);
  color: var(--normal);
  padding-block: 12px 0;
}
.data-actions {
  flex-wrap: wrap;
}
.update-section p {
  margin-top: 8px;
  font-size: 12.5px;
}
.update-section p:not(.red) {
  color: var(--muted);
}
[role='tab'] .dot {
  background: var(--accent);
}
:deep(.form-row) {
  padding: 10px 0;
}
.prediction-heading,
.git-message-mode {
  margin-top: 16px;
}
#settings-prediction :deep(.form-row),
.git-message-mode {
  flex-wrap: wrap;
  gap: 8px;
}
#settings-prediction :deep(button.choice-trigger.form),
.git-message-mode :deep(button.choice-trigger.form) {
  max-width: 100%;
}
.prediction-count :deep(button.choice-trigger.field),
.git-message-mode :deep(button.choice-trigger.field) {
  width: auto;
}
.warning {
  margin-top: 8px;
  padding: 10px 12px;
  align-items: flex-start;
  color: var(--amber);
  background: color-mix(in srgb, var(--amber) 8%, transparent);
  border-radius: var(--radius-button);
}
.warning svg {
  margin-top: 2px;
}
#settings-appearance {
  padding-block: 20px 14px;
}
.motion-mode {
  flex-wrap: wrap;
  gap: 8px;
  margin: -4px 38px 8px 0;
}
.motion-mode h4 {
  margin: 0;
}
.swatches,
.radius-options {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin: 8px 0 12px;
}
.swatches label,
.radius-options label {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 5px 0;
  border-radius: var(--radius-button);
  border: 1px solid var(--border);
  color: var(--normal);
  font-size: var(--type-label);
  font-weight: 500;
  cursor: pointer;
}
.swatches label:hover,
.radius-options label:hover {
  background: var(--hover);
}
.swatches label:has(:checked),
.radius-options label:has(:checked) {
  border-color: var(--tint);
  background: var(--highlight);
  color: var(--text);
}
.swatches input,
.radius-options input {
  position: absolute;
  inset: 0;
  margin: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
  opacity: 0;
}
.swatches label:has(:focus-visible),
.radius-options label:has(:focus-visible) {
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
.radius-options {
  --tint: var(--accent);
}
.radius-options label {
  min-height: 36px;
  border-radius: var(--radius-menu);
}
.radius-options span {
  display: grid;
  place-items: center;
  width: 23px;
  height: 17px;
  border: 1.5px solid currentColor;
  border-radius: var(--radius-small);
}
.radius-options label:has(:checked) span {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--ink);
}
.radius-options svg {
  stroke-width: 3;
}
.appearance-options {
  margin-bottom: 10px;
  padding-inline: 14px;
  background: color-mix(in srgb, var(--raised) 55%, var(--surface));
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
}
.appearance-options > .row {
  display: flex;
  min-height: 40px;
  gap: 4px 10px;
  padding-block: 6px;
  flex-wrap: wrap;
  font-size: 13px;
}
.appearance-options > .row + .row {
  border-top: 1px solid var(--border);
}
.motion-mode :deep(button.choice-trigger.field) {
  width: auto;
  max-width: 100%;
  flex: none;
  padding-block: 4px;
}
.shortcut .red {
  flex-basis: 100%;
}
.appearance-heading {
  gap: 6px;
}
.md-settings > .row {
  justify-content: space-between;
  flex-wrap: wrap;
}
.appearance-heading h4,
.md-settings h4 {
  margin: 0;
}
.md-settings .segments button {
  font-size: 12.5px;
  padding: 4px 11px;
}
.md-sample {
  margin-top: 8px;
  font-size: 13px;
}
.md-sample :is(th, td) {
  padding: 4px 12px;
}
.panel > .preference {
  gap: 12px;
  font-size: 13px;
  padding: 12px 0;
}
.preference + .preference {
  margin-top: var(--item-gap);
  border-top: 1px solid var(--border);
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
  padding: 12px 20px;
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
  .swatches label,
  .radius-options label {
    gap: 6px;
    min-height: 36px;
  }
  .sample {
    width: 20px;
    height: 20px;
  }
  .radius-options span {
    width: 20px;
  }
  .md-settings .segments button {
    font-size: 12px;
    padding-inline: 4px;
  }
  .md-settings h4 {
    font-size: 13px;
  }
  .dialog-actions {
    padding: 10px;
  }
  .dialog-actions button {
    padding-inline: 8px;
  }
}
@media (max-width: 500px) {
  .md-settings > .row {
    gap: 6px;
  }
  .md-settings h4 {
    font-size: 12px;
  }
}
@media (max-width: 460px) {
  .swatches,
  .radius-options {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
