<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import {
  Check,
  Copy,
  Expand,
  FileCode2,
  FileText,
  FileWarning,
  Image as ImageIcon,
  LoaderCircle,
  MessageSquarePlus,
  X,
} from 'lucide-vue-next'
import { message, nameOf, toast } from './board'
import {
  isMarkdown,
  isPreviewImage,
  previewInputs,
  rangeSuffix,
  type InsertRange,
  type SourceRange,
  type SourceRef,
} from './fileRefs'
import { readImage, readText, type PreviewImage } from './previewFiles'
import { useContextMenu } from './contextMenu'
import { copy } from './messageActions'
import SourceView from './SourceView.vue'
import MarkdownView from './MarkdownView.vue'
import ImageView from './ImageView.vue'

defineProps<{ light: boolean }>()
type Target = SourceRef & {
  cwd: string
  external: boolean
  anchor: HTMLElement
  picker?: string
  insert?: InsertRange
}
const file = shallowRef<Target>()
const code = ref<string>()
const image = shallowRef<PreviewImage>()
const raw = ref(false)
const markdown = computed(() => !!file.value && isMarkdown(file.value.path))
const picture = computed(() => !!file.value && isPreviewImage(file.value.path))
const switchable = computed(() => !!code.value && (markdown.value || picture.value))
const error = ref('')
const full = ref(false)
const copied = ref(false)
const copyFailed = ref(false)
const panel = ref<HTMLElement>()
const view = ref<InstanceType<typeof SourceView | typeof MarkdownView>>()
const { menu, position, keys } = useContextMenu()
const excerpt = shallowRef<{ range: SourceRange; text: string }>()
const parentDialog = computed(() => file.value?.anchor.closest('dialog[open]'))
const folder = computed(() => {
  const f = file.value!
  return nameOf(f.cwd) + (f.path.includes('/') ? ' / ' + f.path.slice(0, f.path.lastIndexOf('/')) : '')
})
let delay: number | undefined
let leave: number | undefined
let reset: number | undefined

function dismiss() {
  const returnFocus =
    !full.value && file.value?.picker && panel.value?.contains(document.activeElement)
      ? file.value.anchor.closest('[data-draft-input]')?.querySelector<HTMLElement>('textarea, .ProseMirror')
      : null
  menu.value?.hidePopover()
  excerpt.value = undefined
  clearTimeout(delay)
  clearTimeout(leave)
  clearTimeout(reset)
  file.value = undefined
  code.value = undefined
  image.value = undefined
  raw.value = false
  error.value = ''
  copied.value = false
  copyFailed.value = false
  full.value = false
  returnFocus?.focus({ preventScroll: true })
}
function hide() {
  if (!full.value) dismiss()
}
function keep() {
  clearTimeout(leave)
}
function later() {
  if (menu.value?.matches(':popover-open')) return
  clearTimeout(delay)
  keep()
  leave = window.setTimeout(hide, 180)
}
function place(el: HTMLElement, anchor: HTMLElement) {
  const box = anchor.getBoundingClientRect()
  const gap = 8
  const menu = anchor.closest('.suggest')?.getBoundingClientRect()
  if (menu && innerWidth - menu.right >= 360) {
    el.style.maxWidth = innerWidth - menu.right - 2 * gap + 'px'
    el.style.left = menu.right + gap + 'px'
    el.style.top = Math.max(gap, Math.min(box.top - 16, innerHeight - el.offsetHeight - gap)) + 'px'
    return
  }
  const above = box.top - 2 * gap
  const below = innerHeight - box.bottom - 2 * gap
  const up = above > below
  el.style.maxHeight = Math.max(150, above, below) + 'px'
  el.style.left = Math.max(gap, Math.min(box.left - 14, innerWidth - el.offsetWidth - gap)) + 'px'
  el.style.top = Math.max(gap, up ? box.top - gap - el.offsetHeight : box.bottom + gap) + 'px'
}
async function open(anchor: HTMLElement, expand: boolean, location?: { cwd: string; path: string }) {
  if (full.value) return
  clearTimeout(delay)
  keep()
  // Expanding keeps the original draft and insertion point even when the
  // picker closes as the modal takes focus.
  const existing = expand && file.value?.anchor === anchor
  if (!existing) {
    const project = anchor.closest<HTMLElement>('[data-source-root]')?.dataset.sourceRoot
    const cwd = location?.cwd ?? project
    const path = location?.path ?? anchor.dataset.source ?? anchor.dataset.openFile
    if (!cwd || !path || !anchor.isConnected) return
    dismiss()
    const input =
      anchor.closest<HTMLElement>('[data-draft-input]') ??
      anchor.closest('.pane')?.querySelector<HTMLElement>(':scope > [data-draft-input]')
    file.value = {
      anchor,
      cwd,
      external: cwd !== project,
      path,
      picker: anchor.closest('.suggest') ? input?.dataset.draftInput : undefined,
      insert: input ? previewInputs.get(input)?.(anchor) : undefined,
      line: Number(anchor.dataset.line) || undefined,
      column: Number(anchor.dataset.column) || undefined,
      end: Number(anchor.dataset.end) || undefined,
      endColumn: Number(anchor.dataset.endColumn) || undefined,
    }
    // Preserve line and column accuracy for references into Markdown and SVG.
    raw.value = !!file.value.line
  }
  const current = file.value!
  full.value = expand
  await nextTick()
  const el = panel.value
  if (!el || current !== file.value) return
  if (expand) {
    ;(el as HTMLDialogElement).showModal()
  } else {
    el.showPopover()
    place(el, anchor)
  }
  if (existing) return
  try {
    if (picture.value) {
      const result = await readImage(current.cwd, current.path)
      if (file.value !== current) return
      image.value = result
      code.value = result.source
    } else {
      const result = await readText(current.cwd, current.path)
      if (file.value === current) code.value = result
    }
  } catch (e) {
    if (file.value === current) error.value = message(e)
  }
}
async function viewKey(event: KeyboardEvent) {
  if (!full.value) return
  if (switchable.value && !raw.value && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'g') {
    event.preventDefault()
    raw.value = true
    await nextTick()
  }
  view.value?.keys(event)
}
defineExpose({ open, hide })
function reference(event: Event) {
  return (event.target as Element)?.closest?.<HTMLElement>('[data-source-root] button[data-source]')
}
function hover(event: PointerEvent) {
  if (event.pointerType === 'touch' || full.value || menu.value?.matches(':popover-open')) return
  const anchor = reference(event)
  if (!anchor || anchor.contains(event.relatedTarget as Node | null)) return
  // Leaving another reference must not cancel this one's pending hover.
  keep()
  clearTimeout(delay)
  if (file.value?.anchor === anchor) return
  if (file.value) dismiss()
  delay = window.setTimeout(() => void open(anchor, false), 300)
}
function out(event: PointerEvent) {
  const anchor = reference(event)
  if (anchor && !anchor.contains(event.relatedTarget as Node | null)) later()
}
function click(event: MouseEvent) {
  const anchor = reference(event)
  if (anchor) void open(anchor, true)
  else if (!panel.value?.contains(event.target as Node)) hide()
}
function scroll(event: Event) {
  if (file.value && !full.value && !panel.value?.contains(event.target as Node)) hide()
}
function escape(event: KeyboardEvent) {
  if (full.value || !file.value || menu.value?.matches(':popover-open')) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    hide()
  } else if (file.value.picker && !panel.value?.contains(event.target as Node)) hide()
}
function keepSuggestionFocus(event: MouseEvent) {
  // The @ picker closes on blur. Keep it mounted for actions in the hover card.
  if (!full.value && file.value?.anchor.closest('.suggest') && (event.target as Element).closest('button'))
    event.preventDefault()
}
function close() {
  if (full.value) (panel.value as HTMLDialogElement)?.close()
  else dismiss()
}
async function selectionMenu(event: MouseEvent, range: SourceRange, text: string) {
  keep()
  excerpt.value = { range, text }
  await nextTick()
  position(event.clientX, event.clientY)
}
function sendSelection() {
  const insert = file.value?.insert
  const range = excerpt.value?.range
  if (!insert || !range) return
  menu.value?.hidePopover()
  close()
  if (!insert(range)) toast('草稿已变化，请重新选择代码')
}
function copySelection() {
  if (excerpt.value) void copy(excerpt.value.text, '选中代码')
  menu.value?.hidePopover()
}
async function copyFile() {
  if (!code.value) return
  const current = file.value
  try {
    await navigator.clipboard.writeText(code.value)
    if (current !== file.value) return
    copied.value = true
    copyFailed.value = false
  } catch {
    if (current !== file.value) return
    copyFailed.value = true
  }
  clearTimeout(reset)
  reset = window.setTimeout(() => {
    copied.value = false
    copyFailed.value = false
  }, 2000)
}
onMounted(() => {
  document.addEventListener('pointerover', hover)
  document.addEventListener('pointerout', out)
  document.addEventListener('click', click)
  document.addEventListener('scroll', scroll, true)
  document.addEventListener('keydown', escape, true)
  window.addEventListener('resize', hide)
})
onUnmounted(() => {
  dismiss()
  document.removeEventListener('pointerover', hover)
  document.removeEventListener('pointerout', out)
  document.removeEventListener('click', click)
  document.removeEventListener('scroll', scroll, true)
  document.removeEventListener('keydown', escape, true)
  window.removeEventListener('resize', hide)
})
</script>

<template>
  <Teleport v-if="file" :disabled="!parentDialog || full" :to="parentDialog || 'body'">
    <component
      :is="full ? 'dialog' : 'div'"
      ref="panel"
      class="source-panel"
      :class="full ? 'source-full' : 'source-peek'"
      :popover="full ? undefined : 'manual'"
      :data-picker="file.picker"
      :aria-label="full ? '文件预览' : '文件速览'"
      @pointerenter="keep"
      @mousedown="keepSuggestionFocus"
      @pointerleave="!full && later()"
      @click.self="close"
      @close="dismiss"
      @keydown.stop="viewKey"
    >
      <header class="row">
        <span class="type-icon"
          ><component :is="picture ? ImageIcon : markdown ? FileText : FileCode2" :size="19"
        /></span>
        <div class="identity">
          <strong class="truncate">{{ nameOf(file.path) }}</strong>
          <bdi class="truncate" :title="file.path">{{ folder }}</bdi>
        </div>
        <div v-if="switchable" class="segments" role="group" aria-label="文件显示方式">
          <button :class="{ chosen: !raw }" :aria-pressed="!raw" @click="raw = false">预览</button>
          <button :class="{ chosen: raw }" :aria-pressed="raw" @click="raw = true">源码</button>
        </div>
        <small v-if="copyFailed" role="status">复制失败，请手动复制</small>
        <button
          v-if="code"
          class="icon"
          :title="copied ? '已复制' : switchable && !raw ? '复制源码' : '复制全文'"
          @click="copyFile"
        >
          <Check v-if="copied" class="accent" /><Copy v-else />
        </button>
        <button v-if="!full" class="expand" title="查看完整文件" @click="open(file.anchor, true)">
          <Expand :size="14" />查看完整文件
        </button>
        <button class="icon" title="关闭文件预览" @click="close"><X /></button>
      </header>
      <ImageView
        v-if="image && !(code && raw)"
        :key="file.path"
        :image="image"
        :name="nameOf(file.path)"
        :full="full"
        @expand="open(file.anchor, true)"
      />
      <MarkdownView
        v-else-if="markdown && code && !raw"
        :key="file.path"
        ref="view"
        :source="code"
        :path="file.path"
        :cwd="file.cwd"
        :external="file.external"
        :full="full"
        @open-thread="close"
      />
      <SourceView
        v-else-if="code"
        :key="file.path"
        ref="view"
        :file="file"
        :full="full"
        :source="code"
        :light="light"
        @selection-menu="selectionMenu"
      />
      <div v-else class="empty-source row">
        <FileWarning v-if="error" :size="19" />
        <LoaderCircle v-else-if="code === undefined" class="spin" :size="18" />
        {{ error || (code === undefined ? '正在读取文件…' : '空文件') }}
      </div>
      <div
        ref="menu"
        class="context-menu menu-list source-actions"
        role="menu"
        aria-label="选中代码"
        popover="auto"
        @keydown.stop="keys"
        @mousedown.prevent
      >
        <div v-if="excerpt" class="truncate" dir="rtl">
          <bdi>{{ nameOf(file.path) }}{{ rangeSuffix(excerpt.range) }}</bdi>
        </div>
        <button role="menuitem" :disabled="!file.insert" @click="sendSelection">
          <MessageSquarePlus />发送到输入框
        </button>
        <button role="menuitem" @click="copySelection"><Copy />复制</button>
      </div>
    </component>
  </Teleport>
</template>

<style>
button.source-link {
  display: inline;
  font: inherit;
  white-space: normal;
  text-align: left;
  color: var(--accent);
  border-radius: var(--radius-inline);
  overflow-wrap: anywhere;
}
button.source-link::before {
  content: '';
  display: inline-block;
  width: 1em;
  height: 1em;
  vertical-align: -0.15em;
  margin-right: 3px;
  background: currentColor;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-7-7Zm0 0v7h7M10 12l-2 2 2 2m4-4 2 2-2 2'/%3E%3C/svg%3E")
    center / contain no-repeat;
}
button.source-link:not(:disabled):hover {
  color: var(--accent);
  background: var(--highlight);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.file-block button.source-link {
  display: inline-flex;
  gap: 5px;
  min-width: 0;
  white-space: nowrap;
  color: var(--accent);
  max-width: 100%;
}
.file-block button.source-link::before {
  flex: none;
  margin-right: 0;
}
.file-block button:last-child {
  flex: none;
}
.source-link code {
  color: inherit;
}
</style>
<style scoped>
.source-actions .truncate {
  padding: 6px 10px;
  text-align: left;
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.source-panel {
  container-type: inline-size;
  border: 1px solid var(--edge);
  background: var(--surface);
  color: var(--text);
  padding: 0;
  overflow: hidden;
  text-align: left;
}
.source-peek {
  inset: auto;
  position: fixed;
  width: min(575px, calc(100vw - 16px));
  height: min(363px, 54vh);
  margin: 0;
  box-shadow:
    0 14px 46px #08061538,
    0 3px 10px #08061514;
  border-radius: var(--radius-popover);
}
.source-full {
  width: min(1080px, 94vw);
  height: min(88vh, 1020px);
  border-radius: var(--radius-pane);
}
.source-panel[open],
.source-panel:popover-open {
  display: flex;
  flex-direction: column;
}
header {
  border-bottom: 1px solid var(--border);
  padding: 11px 14px 11px 17px;
  gap: 9px;
}
.type-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  color: var(--accent);
  background: var(--highlight);
  border-radius: var(--radius-item);
  flex: none;
}
.identity {
  flex: 1;
  min-width: 0;
  font-size: 14px;
}
.identity > * {
  display: block;
}
.identity bdi {
  color: var(--muted);
  font-size: 12px;
}
.expand {
  color: var(--accent);
  font-size: 12px;
  gap: 5px;
  background: var(--highlight);
  padding: 6px 9px;
}
.empty-source {
  flex: 1;
  justify-content: center;
  color: var(--muted);
  font-size: 13px;
}
@container (max-width: 500px) {
  header {
    padding-inline: 10px;
    gap: 5px;
  }
  .type-icon {
    display: none;
  }
  .segments button {
    padding: 4px 7px;
  }
  .expand {
    width: 28px;
    height: 28px;
    font-size: 0;
    gap: 0;
  }
}
</style>
