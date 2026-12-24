<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FileMinus2, FileText, Folder, X } from 'lucide-vue-next'
import { useContextMenu } from './contextMenu'
import ChoiceMenu from './ChoiceMenu.vue'
import type { GitStatus, IgnoreChange } from './git'

const props = defineProps<{ repo: GitStatus; disabled: boolean }>()
const emit = defineEmits<{ save: [change: IgnoreChange] }>()
const { menu, keys, position } = useContextMenu()
const dialog = ref<HTMLDialogElement>()
const source = ref('')
const target = ref('')
const directory = ref('')
function parents(path: string) {
  const result: string[] = []
  for (let i = path.length - 2; i >= 0; --i) {
    if (path[i] === '/') result.push(path.slice(0, i + 1))
  }
  return result
}
const scopes = computed(() =>
  [source.value, ...parents(source.value)].map((value) => ({
    value,
    label: value,
    icon: value.endsWith('/') ? Folder : FileText,
    tag: value.endsWith('/') ? '整个目录' : '仅此文件',
  })),
)
const destinations = computed(() =>
  ['', ...parents(target.value).reverse()].map((value) => ({
    value,
    label: value + '.gitignore',
    tag: value ? undefined : '仓库根目录',
    icon: FileMinus2,
  })),
)
const rule = computed(() => {
  const relative = target.value.slice(directory.value.length)
  return '/' + relative.replace(/[*?\[\]]/g, '\\$&').replace(/ +$/, (s) => '\\ '.repeat(s.length))
})
const tracked = computed(() =>
  props.repo.files.some(
    (f) =>
      f.kind !== '?' &&
      (target.value.endsWith('/') ? f.path.startsWith(target.value) : f.path === target.value),
  ),
)
function open(event: MouseEvent | KeyboardEvent, path: string) {
  if (props.disabled) return
  source.value = target.value = path
  directory.value = ''
  const row = (event.currentTarget as HTMLElement).getBoundingClientRect()
  if ('clientX' in event && (event.clientX || event.clientY)) position(event.clientX, event.clientY)
  else position(row.left + 12, row.bottom)
}
function choose(path: string) {
  target.value = path
  if (!destinations.value.some((option) => option.value === directory.value)) directory.value = ''
}
function edit() {
  menu.value?.hidePopover()
  if (!props.disabled) dialog.value?.showModal()
}
function save() {
  if (props.disabled) return
  dialog.value?.close()
  emit('save', { ignore: target.value, dir: directory.value })
}
watch(
  () => [props.repo.root, props.repo.version] as const,
  (next, previous) => {
    if (next[0] === previous[0] && next[1] === previous[1]) return
    menu.value?.hidePopover()
    dialog.value?.close()
  },
)
defineExpose({ open })
</script>

<template>
  <div
    ref="menu"
    popover="auto"
    role="menu"
    aria-label="变更操作"
    class="context-menu menu-list scroll ignore-menu"
    @keydown.stop="keys"
  >
    <button role="menuitem" :disabled="disabled" @click="edit"><FileMinus2 />添加到 .gitignore</button>
  </div>
  <dialog
    ref="dialog"
    class="lib-dialog lib-editor ignore-dialog"
    aria-label="添加到 .gitignore"
    @click.self="dialog?.close()"
  >
    <header class="editor-head row">
      <h2>添加到 .gitignore</h2>
      <button type="button" class="icon ml" title="关闭" @click="dialog?.close()"><X /></button>
    </header>
    <div class="editor-body scroll">
      <div class="field-block">
        <strong>忽略范围</strong>
        <ChoiceMenu
          match-width
          label="忽略范围"
          kind="field"
          :options="scopes"
          :value="target"
          :disabled="scopes.length === 1"
          @change="choose"
        />
      </div>
      <div class="field-block">
        <strong>写入位置</strong>
        <ChoiceMenu
          match-width
          label="写入位置"
          kind="field"
          :options="destinations"
          :value="directory"
          :disabled="destinations.length === 1"
          @change="directory = $event"
        />
      </div>
      <div class="preview">
        <span>{{ directory }}.gitignore</span>
        <code>{{ rule }}</code>
      </div>
      <p v-if="tracked" class="notice">
        范围内有已跟踪的文件。添加规则不会取消跟踪或暂存，它们仍会出现在变更中。
      </p>
      <p v-else>
        {{
          target.endsWith('/')
            ? '将忽略这个目录下的所有未跟踪文件，包括筛选隐藏的文件。'
            : '只忽略这个路径，保留本地文件。'
        }}
      </p>
    </div>
    <div class="footbar row">
      <button class="secondary ml" @click="dialog?.close()">取消</button>
      <button class="primary" :disabled="disabled" @click="save">添加规则</button>
    </div>
  </dialog>
</template>

<style scoped>
.ignore-dialog {
  width: min(520px, 94vw);
  font-size: 14px;
}
.ignore-dialog .editor-body {
  display: grid;
  gap: 18px;
}
.field-block,
.preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.ignore-dialog .field-block :deep(.choice-trigger:disabled) {
  opacity: 1;
  color: var(--normal);
}
.field-block :deep(.choice-trigger:disabled .arrow) {
  visibility: hidden;
}
.preview {
  border-radius: var(--radius-item);
  padding: 12px 14px;
  background: var(--side);
  border: 1px solid var(--border);
  overflow-wrap: anywhere;
}
.preview span,
p {
  font-size: 13px;
  line-height: 1.6;
  color: var(--muted);
  margin: 0;
}
.preview code {
  color: var(--accent);
  white-space: pre-wrap;
}
.notice {
  color: var(--amber);
}
.footbar {
  gap: 8px;
}
</style>
