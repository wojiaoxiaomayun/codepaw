<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { call } from 'mygo-runtime'
import {
  AppWindow,
  ChevronRight,
  ExternalLink,
  Eye,
  FolderOpen,
  Globe,
  Monitor,
  Settings2,
} from 'lucide-vue-next'
import { message, toast } from './board'
import { useContextMenu } from './contextMenu'
import { replyFileLocation } from './documents'
import { linkActivated } from './markdown'
import { isDocument } from './turnChanges'
import {
  extension,
  externalAllowed,
  fileRules,
  openExternalFile,
  ruleFor,
  rulesVersion,
  saveFileRules,
  type FileRule,
  type OpenMethod,
} from './fileRules'
import FileRuleDialog from './FileRuleDialog.vue'
import FilePreview from './FilePreview.vue'

defineProps<{ light: boolean }>()
const preview = ref<InstanceType<typeof FilePreview>>()
const { menu, submenu, trigger, position, showSubmenu, leaveSubmenu, menuScrolled, keys } = useContextMenu()
type FileTarget = { anchor: HTMLElement; cwd: string; path: string }
const target = shallowRef<FileTarget>()
const ext = computed(() => extension(target.value?.path || ''))
const rule = computed(() => ruleFor(target.value?.path || ''))
const external = computed(() => externalAllowed(ext.value))
const canPreview = computed(() => !isDocument(target.value?.path || ''))
const inline = ref(false)
const editing = shallowRef<{ rules: FileRule[]; version: string; index: number; ext: string }>()

function targetFor(anchor: HTMLElement | null): FileTarget | undefined {
  const path = anchor?.dataset.openFile || anchor?.dataset.source
  const cwd = anchor?.closest<HTMLElement>('[data-source-root]')?.dataset.sourceRoot
  if (!anchor || !path || cwd === undefined || anchor.closest('dialog')) return
  const location = anchor.classList.contains('file-link') ? replyFileLocation(cwd, path) : { cwd, path }
  if (location.cwd) return { anchor, ...location }
}

async function context(event: MouseEvent) {
  const file = targetFor(
    (event.target as Element).closest<HTMLElement>(
      '[data-open-file], .answer button[data-source], .user-message button[data-source]',
    ),
  )
  if (!file) return
  event.preventDefault()
  preview.value?.hide()
  menu.value?.hidePopover()
  target.value = file
  // A second panel may cover the parent menu near the middle of a narrow window.
  inline.value = innerWidth < 620
  await nextTick()
  position(event.clientX, event.clientY)
}

function configure() {
  menu.value?.hidePopover()
  editing.value = {
    rules: fileRules.value,
    version: rulesVersion.value,
    ext: ext.value,
    index: fileRules.value.findIndex((r) => r.extensions.includes(ext.value)),
  }
}

async function save(list: FileRule[]) {
  await saveFileRules(list, editing.value!.version)
  toast('已保存文件打开规则')
}

function activate(event: MouseEvent | KeyboardEvent) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return
  if (event instanceof KeyboardEvent ? event.key !== 'Enter' : event.button !== 0) return
  const file = targetFor(event.target.closest<HTMLElement>('.markdown .file-link'))
  if (file && linkActivated(event, file.anchor)) void open(undefined, file)
}

async function open(method?: OpenMethod | 'reveal', file = target.value) {
  if (!file) return
  menu.value?.hidePopover()
  const { anchor, cwd, path } = file
  const preferred = anchor.hasAttribute('data-preview') ? 'preview' : ruleFor(path)?.method
  try {
    if (method === 'reveal') await call('Board.RevealDocument', cwd, path)
    else if ((method ?? preferred) === 'preview') await preview.value?.open(anchor, true, { cwd, path })
    else if (method) await call('Board.OpenFileWith', cwd, path, method)
    else await openExternalFile(cwd, path)
  } catch (e) {
    toast('无法打开文件 · ' + message(e))
  }
}
onMounted(() => {
  document.addEventListener('contextmenu', context)
  document.addEventListener('mousedown', activate)
  document.addEventListener('click', activate)
  document.addEventListener('keydown', activate)
})
onUnmounted(() => {
  document.removeEventListener('contextmenu', context)
  document.removeEventListener('mousedown', activate)
  document.removeEventListener('click', activate)
  document.removeEventListener('keydown', activate)
})
</script>

<template>
  <FilePreview ref="preview" :light="light" />
  <div
    ref="menu"
    class="file-menu context-menu menu-list scroll"
    popover="auto"
    role="menu"
    aria-label="文件操作"
    @keydown.stop="keys"
    @scroll="menuScrolled"
  >
    <button v-if="external && rule?.method !== 'preview'" @click="open()"><ExternalLink />打开</button>
    <button
      :disabled="!canPreview"
      :title="!canPreview ? '此格式暂不支持内置预览' : undefined"
      @click="open('preview')"
    >
      <Eye />用 CodePaw 预览
    </button>
    <div
      v-if="external"
      class="menu-branch"
      @mouseenter="!inline && showSubmenu()"
      @mouseleave="leaveSubmenu"
    >
      <button
        v-if="!inline"
        ref="trigger"
        popovertarget="file-open-with"
        aria-haspopup="menu"
        @click.prevent="showSubmenu(true)"
        @keydown.right.prevent="showSubmenu(true)"
      >
        <AppWindow />打开方式<ChevronRight class="ml" />
      </button>
      <hr v-if="inline" />
      <div
        id="file-open-with"
        ref="submenu"
        class="menu-list"
        :class="{ 'context-menu scroll': !inline }"
        :popover="inline ? undefined : 'auto'"
        role="menu"
        aria-label="临时打开方式"
      >
        <button @click="open('system')">
          <Monitor />{{ inline ? '用系统默认应用打开' : '系统默认应用' }}
        </button>
        <button @click="open('browser')"><Globe />{{ inline ? '用默认浏览器打开' : '默认浏览器' }}</button>
        <button @click="open('app')"><AppWindow />选择其他应用…</button>
      </div>
      <hr v-if="inline" />
    </div>
    <button @click="open('reveal')"><FolderOpen />在文件夹中显示</button>
    <template v-if="ext">
      <hr />
      <button @click="configure">
        <Settings2 /><span class="truncate">{{ rule ? '编辑' : '添加' }} .{{ ext }} 打开规则…</span>
      </button>
    </template>
  </div>
  <FileRuleDialog
    v-if="editing"
    :rules="editing.rules"
    :index="editing.index"
    :quick-ext="editing.ext"
    :save="save"
    @close="editing = undefined"
  />
</template>

<style scoped>
.file-menu {
  width: min(225px, 100vw - 16px);
}
#file-open-with[popover] {
  width: min(182px, 100vw - 16px);
}
</style>
