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
const target = shallowRef<{ anchor: HTMLElement; cwd: string; path: string }>()
const ext = computed(() => extension(target.value?.path || ''))
const rule = computed(() => ruleFor(target.value?.path || ''))
const external = computed(() => externalAllowed(ext.value))
const canPreview = computed(() => !isDocument(target.value?.path || ''))
const inline = ref(false)
const editing = shallowRef<{ rules: FileRule[]; version: string; index: number; ext: string }>()

async function context(event: MouseEvent) {
  const anchor = (event.target as Element).closest<HTMLElement>(
    '[data-open-file], .answer button[data-source], .user-message button[data-source]',
  )
  const path = anchor?.dataset.openFile || anchor?.dataset.source
  const cwd = anchor?.closest<HTMLElement>('[data-source-root]')?.dataset.sourceRoot
  if (!anchor || !path || !cwd || anchor.closest('dialog')) return
  event.preventDefault()
  preview.value?.hide()
  menu.value?.hidePopover()
  target.value = { anchor, cwd, path }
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

async function open(method?: OpenMethod | 'reveal') {
  const file = target.value
  if (!file) return
  menu.value?.hidePopover()
  const { cwd, path, anchor } = file
  try {
    if (method === 'reveal') await call('Board.RevealDocument', cwd, path)
    else if ((method ?? rule.value?.method) === 'preview') await preview.value?.open(anchor, true)
    else if (method) await call('Board.OpenFileWith', cwd, path, method)
    else await openExternalFile(cwd, path)
  } catch (e) {
    toast('无法打开文件 · ' + message(e))
  }
}
onMounted(() => document.addEventListener('contextmenu', context))
onUnmounted(() => document.removeEventListener('contextmenu', context))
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
