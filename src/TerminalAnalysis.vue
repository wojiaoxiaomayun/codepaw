<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Eraser,
  MessageSquare,
  MessageSquarePlus,
  Sparkles,
  X,
} from 'lucide-vue-next'
import {
  connected,
  enqueue,
  isTemporary,
  make,
  message,
  nameOf,
  newTemporaryWorkspace,
  openTask,
  previewSessions,
  same,
  sessionDefaults,
  stateLabel,
  toast,
  view,
  visible,
} from './board'
import { useContextMenu } from './contextMenu'
import { copy } from './messageActions'
import { textStats } from './textPreview'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import { terminalDraft, type TerminalExcerpt } from './terminalOutput'

const props = defineProps<{ cwd: string; exited: boolean }>()
const emit = defineEmits<{ sent: []; paste: []; clear: [] }>()
const target = defineModel<string>('target')
const dialog = ref<HTMLDialogElement>()
const { menu, submenu, trigger, position, showSubmenu, closeSubmenu, leaveSubmenu, keys } = useContextMenu()
const snapshot = ref<TerminalExcerpt>()
const preview = ref<string>()
const stats = computed(() => textStats(preview.value || '').label)
const destination = ref('')
const query = ref('')
const matches = computed(() => previewSessions.value.filter((s) => same(s.cwd, props.cwd)))
const options = computed<Choice[]>(() => {
  const search = query.value.trim().toLowerCase()
  return [
    { value: '', label: isTemporary(props.cwd) ? '新建临时会话' : '新建会话', icon: MessageSquarePlus },
    ...matches.value.map((s) => ({
      value: s.key,
      label: s.title,
      tag: stateLabel(s),
      icon: MessageSquare,
    })),
  ].filter((opt) => opt.label.toLowerCase().includes(search))
})
// Mark the tab's previous destination, but always require a menu choice.
const preferred = computed(() => {
  if (target.value) return matches.value.find((s) => s.key === target.value)
  const current = view.value === 'all' ? visible.value.filter((s) => same(s.cwd, props.cwd)) : []
  if (current.length === 1) return current[0]
})
const chosen = computed(() => matches.value.find((s) => s.key === destination.value))
const missing = computed(() => !!destination.value && !chosen.value)
const queued = computed(() => {
  const s = chosen.value
  return s && (s.active || s.loading || s.starting || s.sending || s.queue.length || s.prompts.length)
})

const creating = ref(false)
async function deliver(text: string) {
  if (creating.value || !text.trim() || missing.value || !connected.value) return
  const waiting = queued.value
  const existing = chosen.value
  let cwd = props.cwd
  if (!existing && isTemporary(cwd)) {
    creating.value = true
    try {
      cwd = await newTemporaryWorkspace()
    } catch (e) {
      return toast(message(e))
    } finally {
      creating.value = false
    }
  }
  const s = existing ?? make(cwd, sessionDefaults.value, undefined, false)
  target.value = s.key
  // Reuse normal queue dispatch, including retry on failure and approval waits.
  // The user's draft and its attachments belong to a different message.
  enqueue(s, terminalDraft(text))
  if (dialog.value?.open) dialog.value.close()
  emit('sent')
  if (view.value !== 'all' || !visible.value.includes(s)) openTask(s)
  toast((s.queuePaused ? '已加入暂停的队列' : waiting ? '已排队分析' : '已提交分析') + ' · ' + nameOf(s.cwd))
}

async function open(event: MouseEvent, output: TerminalExcerpt) {
  closeSubmenu()
  query.value = ''
  snapshot.value = output
  await nextTick()
  position(event.clientX, event.clientY)
}

function copySelection() {
  const output = snapshot.value
  if (!output?.selected) return
  menu.value?.hidePopover()
  void copy(output.text, '终端内容')
}

function paste() {
  menu.value?.hidePopover()
  emit('paste')
}

function clearScreen() {
  menu.value?.hidePopover()
  emit('clear')
}

async function analyze(key: string) {
  const output = snapshot.value
  menu.value?.hidePopover()
  if (!output?.text.trim()) return toast('暂无可分析的输出，请先运行命令或选中报错内容')
  destination.value = key
  if (output.selected) {
    if (!connected.value) return toast('请先连接 Codex')
    deliver(output.text.replaceAll('\r\n', '\n'))
    return
  }
  preview.value = output.text
  await nextTick()
  dialog.value?.showModal()
}

defineExpose({ open })
</script>

<template>
  <div
    ref="menu"
    class="terminal-menu context-menu menu-list"
    popover="auto"
    role="menu"
    aria-label="终端操作"
    @keydown.ctrl.c.prevent="copySelection"
    @keydown.stop="keys"
    @toggle.self="!menu?.matches(':popover-open') && (snapshot = undefined)"
  >
    <button role="menuitem" aria-label="复制" :disabled="!snapshot?.selected" @click="copySelection">
      <Copy />复制<kbd class="ml">Ctrl + C</kbd>
    </button>
    <button role="menuitem" aria-label="粘贴" :disabled="exited" @click="paste">
      <ClipboardPaste />粘贴<kbd class="ml">Ctrl + 右键</kbd>
    </button>
    <div class="menu-branch" @mouseenter="showSubmenu()" @mouseleave="leaveSubmenu">
      <button
        ref="trigger"
        role="menuitem"
        aria-haspopup="menu"
        popovertarget="terminal-sessions"
        @click.prevent="showSubmenu(true)"
        @keydown.right.prevent="showSubmenu(true)"
      >
        <Sparkles class="accent" />AI 分析<ChevronRight class="ml" />
      </button>
      <div
        id="terminal-sessions"
        ref="submenu"
        class="terminal-sessions context-menu menu-list scroll"
        popover="auto"
        role="menu"
        aria-label="接收会话"
      >
        <div class="menu-title truncate" :title="cwd">
          {{ snapshot?.selected ? '发送选中内容' : '预览全部输出' }} · {{ nameOf(cwd) }}
        </div>
        <button
          v-for="opt in options"
          :key="opt.value"
          role="menuitem"
          :title="opt.label"
          :aria-label="opt.label"
          @click="analyze(opt.value)"
        >
          <component :is="opt.icon" />
          <span class="truncate">{{ opt.label }}</span>
          <Check v-if="opt.value === preferred?.key" class="accent" />
          <span v-if="opt.tag" class="ml status">{{ opt.tag }}</span>
        </button>
      </div>
    </div>
    <hr />
    <button role="menuitem" @click="clearScreen"><Eraser />清空终端显示</button>
  </div>
  <dialog
    class="terminal-analysis modal"
    ref="dialog"
    aria-label="分析终端输出"
    @close="preview = undefined"
    @keydown.stop
  >
    <template v-if="preview !== undefined">
      <header class="row">
        <Sparkles :size="17" class="accent" />
        <h3>确认发送终端输出</h3>
        <button class="icon ml" title="关闭预览" @click="dialog?.close()"><X /></button>
      </header>
      <div class="row scope">
        <span class="truncate" :title="cwd">{{ nameOf(cwd) }}</span>
        <ChoiceMenu
          kind="thread"
          label="接收会话"
          form
          :options="options"
          :value="destination"
          :caption="
            destination ? chosen?.title || '请重新选择会话' : isTemporary(cwd) ? '新建临时会话' : '新建会话'
          "
          @change="destination = $event"
          @search="query = $event"
          @dismiss="query = ''"
        />
      </div>
      <label for="terminal-log" class="row">
        全部终端输出<span class="ml status">{{ stats }}</span>
      </label>
      <textarea
        id="terminal-log"
        v-model="preview"
        autofocus
        spellcheck="false"
        @keydown.ctrl.enter.prevent="deliver(preview)"
      />
      <p>请在发送前移除密码、密钥等敏感信息。AI 将分析原因并给出解决步骤。</p>
      <div class="row">
        <span v-if="!connected" class="minus">请先连接 Codex</span>
        <span v-else-if="missing" class="minus">原会话已关闭，请重新选择</span>
        <span v-else-if="chosen?.queuePaused && chosen.queue.length" class="subtle">当前队列已暂停</span>
        <button class="secondary ml" @click="dialog?.close()">取消</button>
        <button
          class="primary"
          :disabled="creating || !connected || missing || !preview.trim()"
          @click="deliver(preview)"
        >
          {{ queued ? '排队分析' : '发送给 AI' }}
        </button>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.terminal-menu {
  width: 174px;
}
.terminal-sessions {
  width: min(270px, 48vw);
}
.menu-title,
.status {
  font-size: 12px;
  color: var(--muted);
}
.status {
  flex: none;
}
.menu-title {
  padding: 6px 10px 8px;
}
.terminal-sessions button:first-of-type {
  color: var(--accent);
}
.terminal-analysis {
  width: min(640px, 94vw);
  font-size: 13px;
}
.scope {
  margin: 16px 0;
  color: var(--muted);
}
.terminal-analysis textarea {
  display: block;
  margin-top: 6px;
  padding: 11px;
  width: 100%;
  height: min(38vh, 320px);
  background: var(--code);
  border: 1px solid var(--edge);
  border-radius: var(--radius-option);
  font:
    13px/1.55 Consolas,
    'Microsoft YaHei UI',
    monospace;
  resize: none;
  user-select: text;
}
.terminal-analysis textarea:focus {
  border-color: var(--accent);
}
.terminal-analysis p {
  margin: 10px 0 16px;
  color: var(--muted);
  line-height: 1.6;
}
</style>
