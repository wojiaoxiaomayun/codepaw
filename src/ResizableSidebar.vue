<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

defineProps<{ collapsed: boolean }>()

const storageKey = 'codepaw.sidebarWidth'
const minimum = 180
const viewport = ref(window.innerWidth)
const maximum = computed(() =>
  Math.max(minimum, Math.min(520, Math.floor(viewport.value * 0.45), viewport.value - 560)),
)
const saved = Number(localStorage.getItem(storageKey))
const preferred = ref<number | null>(Number.isFinite(saved) && saved >= minimum ? saved : null)
const clamp = (value: number) => Math.max(minimum, Math.min(maximum.value, Math.round(value)))
const width = computed(() => clamp(preferred.value ?? (viewport.value <= 1040 ? 194 : 233)))

function onResize() {
  // Only constrain the visible width. Restore the user's preference when the window grows.
  viewport.value = window.innerWidth
}
onMounted(() => window.addEventListener('resize', onResize))
onUnmounted(() => window.removeEventListener('resize', onResize))

function persist() {
  try {
    if (preferred.value === null) localStorage.removeItem(storageKey)
    else localStorage.setItem(storageKey, String(preferred.value))
  } catch {
    // The new width still applies to this window.
  }
}

function setWidth(value: number | null) {
  preferred.value = value === null ? null : clamp(value)
  persist()
}

let offset = 0
function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return
  offset = event.clientX - width.value
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function drag(event: PointerEvent) {
  if (!event.isPrimary || !(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) return
  preferred.value = clamp(event.clientX - offset)
}
</script>

<template>
  <Transition name="sidebar">
    <aside
      v-show="!collapsed"
      id="board-sidebar"
      :inert="collapsed"
      :aria-hidden="collapsed"
      :style="{ width: width + 'px' }"
      :class="{ narrow: width < 225 }"
    >
      <slot />
      <div
        class="sidebar-resizer"
        role="separator"
        tabindex="0"
        aria-label="调整侧栏宽度"
        aria-controls="board-sidebar"
        aria-orientation="vertical"
        :aria-valuemin="minimum"
        :aria-valuemax="maximum"
        :aria-valuenow="width"
        :aria-valuetext="width + ' 像素'"
        title="拖动调整侧栏宽度，双击恢复默认"
        @pointerdown.prevent="start"
        @pointermove="drag"
        @lostpointercapture="persist"
        @dblclick="setWidth(null)"
        @keydown.left.prevent="setWidth(width - 16)"
        @keydown.right.prevent="setWidth(width + 16)"
        @keydown.home.prevent="setWidth(minimum)"
        @keydown.end.prevent="setWidth(maximum)"
      ></div>
    </aside>
  </Transition>
</template>

<style scoped>
aside {
  position: relative;
}
.sidebar-resizer {
  position: absolute;
  inset: 0 -5px 0 auto;
  width: 9px;
  z-index: 4;
  cursor: ew-resize;
  touch-action: none;
  user-select: none;
  --app-region: no-drag;
}
.sidebar-resizer:hover,
.sidebar-resizer:active,
.sidebar-resizer:focus-visible {
  background: linear-gradient(to right, transparent 3px, var(--accent) 3px 5px, transparent 5px);
  outline: none;
}
</style>
