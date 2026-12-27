<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { light } from './defaults'
import { revealHalftone, smooth, pitch } from './imageHalftone'

const props = defineProps<{ image?: HTMLImageElement }>()
const emit = defineEmits<{ done: [] }>()
const canvas = ref<HTMLCanvasElement>()
const moving = ref(false)
const fallback = ref(false)

// Four 32 × 32 noise planes wrap in time. Keep the seed fixed so even a
// narrow frame has both bright and dim patches when motion is disabled.
const values = Float32Array.from({ length: 4 * 32 * 32 }, (_, i) => {
  const value = Math.sin(i + 7) * 10000
  return value - Math.floor(value)
})
function noise(x: number, y: number, t: number) {
  const cell = Math.floor(x) + 32 * Math.floor(y) + 1024 * Math.floor(t)
  const u = smooth(x % 1)
  const v = smooth(y % 1)
  const w = smooth(t % 1)
  const row = (i: number) => values[i % values.length] * (1 - u) + values[(i + 1) % values.length] * u
  const plane = (i: number) => row(i) * (1 - v) + row(i + 32) * v
  return plane(cell) * (1 - w) + plane(cell + 1024) * w
}

function dot(x: number, y: number, width: number, height: number, time: number) {
  const scale = Math.max(70, width / 3.5)
  // Four octaves of value noise with weights 1, 1/2, 1/4 and 1/8.
  let sum = 0
  for (let frequency = 1; frequency <= 8; frequency *= 2) {
    sum += noise((x / scale) * frequency, (y / scale) * frequency, time * 0.32 * frequency) / frequency
  }
  const value = smooth((sum / 1.875 - 0.28) / 0.46)
  const edge = Math.min(x, width - x, y, height - y)
  const alpha = (0.1 + 0.9 * value) * (0.45 + 0.55 * smooth((edge - 8) / 64))
  return { alpha, radius: 0.55 + 2.45 * value }
}

function draw(ctx: CanvasRenderingContext2D, width: number, height: number, time: number) {
  ctx.clearRect(0, 0, width, height)
  const left = (pitch + (width % pitch)) / 2
  const top = (pitch + (height % pitch)) / 2
  for (let y = top; y < height; y += pitch) {
    for (let x = left; x < width; x += pitch) {
      const { alpha, radius } = dot(x, y, width, height, time)
      ctx.globalAlpha = alpha
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

let dispose: (() => void) | undefined
onMounted(() => {
  const started = performance.now()
  const el = canvas.value!
  const ctx = el.getContext('2d')
  fallback.value = !ctx
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let visible = false
  let width = 0
  let height = 0
  let time = 0
  let last = 0
  let frame = 0

  const sizeCanvas = (w: number, h: number) => {
    const scale = Math.min(devicePixelRatio, 2)
    width = w
    height = h
    el.width = Math.round(w * scale)
    el.height = Math.round(h * scale)
    ctx?.scale(scale, scale)
  }

  // Only the decoded image sets the final layout. The original grid becomes
  // a non-interactive overlay, so the preview button works throughout.
  watch(
    () => props.image,
    (image, _, onCleanup) => {
      if (!image) return
      cancelAnimationFrame(frame)
      const done = () => emit('done')
      if (!visible || document.hidden) return done()
      if (ctx && !reduced.matches && performance.now() - started >= 300) {
        const previousWidth = width
        const previousHeight = height
        sizeCanvas(el.clientWidth, el.clientHeight)
        const cancel = revealHalftone(
          ctx,
          image,
          light.value,
          (u, v) => dot(u * previousWidth, v * previousHeight, previousWidth, previousHeight, time),
          done,
        )
        if (cancel) {
          onCleanup(cancel)
          return
        }
      }
      image.animate({ opacity: [0, 1] }, 200)
      done()
    },
    { flush: 'post' },
  )

  const tick = (now: number) => {
    if (!ctx || props.image) return
    if (now - last >= 32) {
      time += Math.min(now - last, 100) / 1000
      last = now
      draw(ctx, width, height, time)
    }
    frame = requestAnimationFrame(tick)
  }
  const refresh = () => {
    cancelAnimationFrame(frame)
    const shown = visible && !document.hidden && width > 0 && height > 0
    if (props.image) {
      if (!shown || reduced.matches) emit('done')
      return
    }
    moving.value = shown && !reduced.matches && !!ctx
    if (!shown || !ctx) return
    draw(ctx, width, height, time)
    last = performance.now()
    if (moving.value) frame = requestAnimationFrame(tick)
  }
  const resize = new ResizeObserver(([entry]) => {
    if (props.image) {
      if (width !== el.clientWidth || height !== el.clientHeight) emit('done')
      return
    }
    sizeCanvas(entry.contentRect.width, entry.contentRect.height)
    refresh()
  })
  const viewport = new IntersectionObserver((entries) => {
    // The stream can resize and scroll back to the last row in one batch.
    visible = entries.at(-1)!.isIntersecting
    refresh()
  })
  resize.observe(el)
  viewport.observe(el)
  reduced.addEventListener('change', refresh)
  document.addEventListener('visibilitychange', refresh)
  dispose = () => {
    cancelAnimationFrame(frame)
    resize.disconnect()
    viewport.disconnect()
    reduced.removeEventListener('change', refresh)
    document.removeEventListener('visibilitychange', refresh)
  }
})
onBeforeUnmount(() => dispose?.())
</script>

<template>
  <div :class="image ? 'halftone' : 'painting'" role="status">
    <span v-if="!image" :class="{ 'progress-copy': moving }">正在生成图片</span>
    <Transition name="dots" appear>
      <div class="matrix" aria-hidden="true">
        <div v-if="moving && !image" class="rim"></div>
        <canvas ref="canvas" :class="{ fallback }"></canvas>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.painting {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  aspect-ratio: 3 / 2;
  max-height: min(42vh, 300px);
  padding: 12px 10px 10px;
  border: 1px solid var(--edge);
  border-radius: var(--radius-card);
  background: var(--raised);
  color: var(--muted);
}
.painting span {
  align-self: start;
  margin-left: 4px;
  font-weight: 500;
  animation-duration: 1.7s;
}
.matrix {
  position: relative;
  flex: 1;
  overflow: hidden;
  border-radius: var(--radius-item);
  background: var(--side);
}
.halftone {
  position: absolute;
  inset: 1px;
  z-index: 1;
  pointer-events: none;
}
.halftone .matrix {
  height: 100%;
  border-radius: var(--radius-card);
  background: none;
  transition: none;
}
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  filter: invert(1) drop-shadow(0 0 3px var(--star)) drop-shadow(0 0 6px var(--accent));
}
.fallback {
  background: radial-gradient(circle, currentColor 1.5px, transparent 2px) center / 20px 20px;
  opacity: 0.5;
  filter: none;
}
.light .painting canvas {
  filter: none;
  opacity: 0.75;
}
.halftone canvas {
  filter: none;
}
.light .rim {
  display: none;
}
.rim {
  position: absolute;
  inset: 0;
  mask:
    linear-gradient(to right, black, transparent 16px, transparent calc(100% - 16px), black),
    linear-gradient(to bottom, black, transparent 16px, transparent calc(100% - 16px), black);
}
.rim::before,
.rim::after {
  content: '';
  position: absolute;
  width: 140%;
  aspect-ratio: 1;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  background: repeating-conic-gradient(transparent, var(--star) 90deg, transparent 180deg);
  animation:
    rotate 8s linear infinite,
    pulse 2.4s ease-in-out infinite;
}
.rim::after {
  background: repeating-conic-gradient(transparent, var(--accent) 60deg, transparent 120deg);
  animation:
    rotate 11s linear infinite reverse,
    pulse 3.7s ease-in-out -1.85s infinite;
}
@media (prefers-reduced-motion: no-preference) {
  .dots-enter-active {
    transition: opacity 500ms ease-out 300ms;
  }
  .dots-enter-from {
    opacity: 0;
  }
}
@keyframes rotate {
  to {
    rotate: 1turn;
  }
}
@keyframes pulse {
  0%,
  100% {
    opacity: 0.03;
  }
  50% {
    opacity: 0.12;
  }
}
</style>
