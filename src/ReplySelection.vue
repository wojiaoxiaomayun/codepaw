<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { MessageSquarePlus } from 'lucide-vue-next'

const emit = defineEmits<{ add: [text: string] }>()
const action = ref<HTMLButtonElement>()
const listeners = new AbortController()
let selecting = false
let frame = 0

function selection() {
  const selected = window.getSelection()
  if (!selected?.rangeCount || selected.isCollapsed) return
  const range = selected.getRangeAt(0)
  const node = range.commonAncestorContainer
  const parent = node instanceof Element ? node : node.parentElement
  const article = parent?.closest('article[data-quotable]')
  if (!article || article.closest('.pane') !== action.value?.closest('.pane')) return
  if (parent?.closest('.diagram-slot, .copy-code, .copy-table')) return
  const text = selected.toString().replace(/^[\r\n]+|[\r\n]+$/g, '')
  if (text.trim()) return { range, text, article }
}

function hide() {
  cancelAnimationFrame(frame)
  if (action.value?.matches(':popover-open')) action.value.hidePopover()
}
function position() {
  const button = action.value
  const current = selection()
  if (!button || !current) return hide()
  const bounds = current.article.closest('.stream')?.getBoundingClientRect()
  if (!bounds) return hide()
  const rect = Array.from(current.range.getClientRects()).find(
    (r) =>
      r.width &&
      r.height &&
      r.bottom > Math.max(0, bounds.top) &&
      r.top < Math.min(innerHeight, bounds.bottom),
  )
  if (!rect) return hide()
  if (!button.matches(':popover-open')) button.showPopover()
  const left = Math.max(rect.left, bounds.left + 6)
  const top = Math.max(rect.top, bounds.top) - button.offsetHeight - 7
  button.style.left =
    Math.max(6, Math.min(left, Math.min(innerWidth, bounds.right) - button.offsetWidth - 6)) + 'px'
  button.style.top = (top < 6 ? rect.bottom + 7 : top) + 'px'
}
function update() {
  if (selecting || window.getSelection()?.isCollapsed) return hide()
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(position)
}
function down(event: PointerEvent) {
  if (action.value?.contains(event.target as Node)) return
  selecting = (event.target as Element)?.closest?.('.pane') === action.value?.closest('.pane')
  hide()
}
function up() {
  if (!selecting) return
  selecting = false
  update()
}
function move() {
  if (action.value?.matches(':popover-open')) update()
}
function add() {
  const current = selection()
  hide()
  if (!current) return
  window.getSelection()?.removeAllRanges()
  emit('add', current.text)
}
onMounted(() => {
  const options = { capture: true, signal: listeners.signal }
  document.addEventListener('selectionchange', update, options)
  window.addEventListener('pointerdown', down, options)
  window.addEventListener('pointerup', up, options)
  window.addEventListener('pointercancel', up, options)
  window.addEventListener('scroll', move, options)
  window.addEventListener('resize', move, options)
})
onBeforeUnmount(() => {
  hide()
  listeners.abort()
})
</script>

<template>
  <button ref="action" class="add-quote" popover="auto" type="button" @mousedown.prevent @click="add">
    <MessageSquarePlus :size="14" />添加到对话
  </button>
</template>

<style scoped>
.add-quote {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 6px 10px;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  border: 1px solid var(--edge);
  border-radius: 9px;
  background: var(--raised);
  color: var(--text);
  box-shadow: var(--shadow);
}
.add-quote:not(:popover-open) {
  display: none;
}
.add-quote svg {
  color: var(--accent);
}
</style>
