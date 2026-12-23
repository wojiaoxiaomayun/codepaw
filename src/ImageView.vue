<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ImageOff, Maximize, Minus, Plus } from 'lucide-vue-next'
import type { PreviewImage } from './previewFiles'

const props = defineProps<{ image: PreviewImage; name: string; full: boolean }>()
defineEmits<{ expand: [] }>()
const stage = ref<HTMLElement>()
const width = ref(0)
const height = ref(0)
const failed = ref(false)
const scale = ref(1)
const x = ref(0)
const y = ref(0)
const moving = ref(false)
const size = computed(() => {
  const bytes = props.image.size
  if (bytes < 1024) return bytes + ' B'
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1048576).toFixed(2) + ' MB'
})
const minimum = ref(0.1)
const maximum = 16

function loaded(event: Event) {
  const img = event.target as HTMLImageElement
  width.value = img.naturalWidth
  height.value = img.naturalHeight
  fit()
}
function fit() {
  const el = stage.value
  if (!el || !width.value || !height.value) return
  scale.value = Math.min(
    1,
    Math.max(1, el.clientWidth - 32) / width.value,
    Math.max(1, el.clientHeight - 32) / height.value,
  )
  minimum.value = Math.min(0.1, scale.value)
  x.value = y.value = 0
}
const observer = new ResizeObserver(fit)
onMounted(() => observer.observe(stage.value!))
onUnmounted(() => observer.disconnect())

function pan(left: number, top: number) {
  const el = stage.value!
  const limitX = Math.max(0, (width.value * scale.value - el.clientWidth) / 2)
  const limitY = Math.max(0, (height.value * scale.value - el.clientHeight) / 2)
  x.value = Math.max(-limitX, Math.min(limitX, left))
  y.value = Math.max(-limitY, Math.min(limitY, top))
}
function zoom(next: number, cx = 0, cy = 0) {
  const prev = scale.value
  scale.value = Math.max(minimum.value, Math.min(maximum, next))
  pan(cx + ((x.value - cx) * scale.value) / prev, cy + ((y.value - cy) * scale.value) / prev)
}
function wheel(event: WheelEvent) {
  if (!props.full || !width.value || !event.deltaY) return
  const rect = stage.value!.getBoundingClientRect()
  const factor = event.deltaY < 0 ? 1.2 : 1 / 1.2
  zoom(
    scale.value * factor,
    event.clientX - rect.left - rect.width / 2,
    event.clientY - rect.top - rect.height / 2,
  )
}
let startX = 0,
  startY = 0
function start(event: PointerEvent) {
  if (!props.full || !event.isPrimary || event.button !== 0) return
  stage.value!.setPointerCapture(event.pointerId)
  moving.value = true
  startX = event.clientX - x.value
  startY = event.clientY - y.value
}
function drag(event: PointerEvent) {
  if (moving.value && event.isPrimary) pan(event.clientX - startX, event.clientY - startY)
}
</script>

<template>
  <div v-if="failed" role="status" class="broken row"><ImageOff :size="18" />图片损坏或无法解码</div>
  <template v-else>
    <div
      ref="stage"
      class="image-stage"
      :class="{ full, moving }"
      @wheel.prevent="wheel"
      @pointerdown="start"
      @pointermove="drag"
      @lostpointercapture="moving = false"
      @click="!full && $emit('expand')"
      @dblclick="full && fit()"
      @contextmenu.prevent
    >
      <img
        :src="image.src"
        :alt="name"
        draggable="false"
        :style="{
          width: width * scale + 'px',
          height: height * scale + 'px',
          transform: 'translate(' + x + 'px,' + y + 'px)',
        }"
        @load="loaded"
        @error="failed = true"
      />
    </div>
    <div class="image-tools row">
      <span v-if="width">{{ width }} × {{ height }} px</span>
      <span>{{ size }}</span>
      <template v-if="full">
        <button class="icon ml" title="缩小" :disabled="scale <= minimum" @click="zoom(scale / 1.25)">
          <Minus />
        </button>
        <button class="ratio" title="原始大小 (100%)" @click="zoom(1)">
          {{ Math.round(scale * 1000) / 10 }}%
        </button>
        <button class="icon" title="放大" :disabled="scale >= maximum" @click="zoom(scale * 1.25)">
          <Plus />
        </button>
        <button class="plain" title="适应窗口" @click="fit"><Maximize :size="15" />适应窗口</button>
      </template>
      <span v-else class="ml">点击查看大图</span>
    </div>
  </template>
</template>

<style scoped>
.broken,
.image-stage {
  flex: 1;
  min-height: 0;
  justify-content: center;
  color: var(--muted);
}
.image-stage {
  display: flex;
  align-items: center;
  background: var(--code);
  overflow: hidden;
  user-select: none;
  touch-action: none;
  cursor: zoom-in;
}
.image-stage.full {
  cursor: grab;
}
.image-stage.moving {
  cursor: grabbing;
}
img {
  pointer-events: none;
  flex: none;
  background: repeating-conic-gradient(var(--raised) 0 25%, var(--surface) 0 50%) 0 / 16px 16px;
}
.image-tools {
  font-size: 12px;
  color: var(--muted);
  padding: 8px 16px;
  gap: 12px;
  font-variant-numeric: tabular-nums;
  border-top: 1px solid var(--border);
}
.ratio {
  padding: 4px;
  min-width: 62px;
  color: var(--text);
}
</style>
