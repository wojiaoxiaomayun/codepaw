<script setup lang="ts">
import { computed, ref } from 'vue'
import { ImageOff, Maximize2, Sparkles } from 'lucide-vue-next'
import type { Item } from './board'
import { preview } from './draft'
import { generatedImageSource, generationIssue } from './messageContent'

const props = defineProps<{ item: Item }>()
const src = computed(() => generatedImageSource(props.item))
const broken = ref('')
// Keep the animation in place while a just-finished image decodes. Scrolling
// back to a completed image should never replay the generation animation.
const waiting = ref(!!props.item.live)
const problem = computed(() => {
  const issue = generationIssue(props.item)
  if (issue) return issue
  return !src.value || broken.value === src.value ? '生成的图片暂时无法显示' : ''
})
</script>

<template>
  <div class="generation">
    <div v-if="item.live || (waiting && !problem)" class="painting" role="status">
      <span class="row"><Sparkles :size="17" />正在生成图片</span>
    </div>
    <div v-else-if="problem" role="status" class="row unavailable"><ImageOff :size="17" />{{ problem }}</div>
    <button
      v-if="!item.live && !problem"
      v-show="!waiting"
      class="artwork"
      title="查看生成图片"
      @click="preview = src"
    >
      <img
        :key="src"
        :src="src"
        alt="生成的图片"
        decoding="async"
        @load="waiting = false"
        @error="broken = src"
      />
      <span aria-hidden="true"><Maximize2 :size="16" /></span>
    </button>
  </div>
</template>

<style scoped>
.generation {
  max-width: 460px;
  margin: 6px 0 14px;
}
.artwork,
.painting {
  position: relative;
  overflow: hidden;
  border-radius: var(--radius-card);
  background: var(--side);
  border: 1px solid var(--edge);
}
.artwork {
  width: fit-content;
  max-width: 100%;
  cursor: zoom-in;
}
.artwork img {
  display: block;
  max-width: 100%;
  max-height: min(58vh, 520px);
  object-fit: contain;
}
.artwork span {
  position: absolute;
  right: 10px;
  bottom: 10px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius-item);
  background: #08091699;
  color: white;
  opacity: 0;
  transition: opacity 150ms;
}
.artwork:is(:hover, :focus-visible) span {
  opacity: 1;
}
.artwork:focus-visible {
  outline-offset: 2px;
}
.unavailable {
  padding: 12px 14px;
  border: 1px solid var(--edge);
  border-radius: var(--radius-menu);
  color: var(--muted);
}
.painting {
  aspect-ratio: 3 / 2;
  max-height: min(42vh, 300px);
  width: 100%;
  display: grid;
  place-items: center;
  isolation: isolate;
  background: var(--raised);
}
.painting::before,
.painting::after {
  content: '';
  position: absolute;
  inset: -50%;
  z-index: -1;
}
.painting::before {
  background:
    radial-gradient(ellipse 30% 27% at 38% 39%, var(--accent), transparent),
    radial-gradient(ellipse 25% 34% at 67% 52%, var(--blue), transparent),
    radial-gradient(ellipse 32% 22% at 40% 72%, var(--green), transparent);
  opacity: 0.55;
  filter: blur(24px);
}
.painting::after {
  background: linear-gradient(115deg, transparent 40%, #ffffff24 50%, transparent 60%);
}
.painting span {
  padding: 9px 15px;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--surface) 85%, transparent);
  font-weight: 550;
  color: var(--text);
}
.painting svg {
  color: var(--accent);
}
@media (prefers-reduced-motion: no-preference) {
  .painting::before {
    animation: drift 9s linear infinite;
  }
  .painting::after {
    animation: sweep 3.2s ease-in-out infinite;
  }
  .painting svg {
    animation: glimmer 1.6s ease-in-out infinite alternate;
  }
  .artwork img {
    animation: reveal 340ms ease-out;
  }
}
@keyframes drift {
  to {
    transform: rotate(1turn);
  }
}
@keyframes sweep {
  from {
    transform: translateX(-55%);
  }
  to {
    transform: translateX(55%);
  }
}
@keyframes glimmer {
  from {
    transform: scale(0.84);
    opacity: 0.7;
  }
  to {
    transform: scale(1.08);
  }
}
@keyframes reveal {
  from {
    opacity: 0;
    transform: scale(1.02);
  }
}
</style>
