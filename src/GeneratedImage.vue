<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { ImageOff, Maximize2 } from 'lucide-vue-next'
import type { Item } from './board'
import { preview } from './draft'
import ImageLoading from './ImageLoading.vue'
import { generatedImageSource, generationIssue } from './messageContent'

const props = defineProps<{ item: Item }>()
const src = computed(() => generatedImageSource(props.item))
const broken = ref('')
// Keep the animation in place while a just-finished image decodes. Scrolling
// back to a completed image should never replay the generation animation.
const waiting = ref(!!props.item.live)
const decoded = shallowRef<HTMLImageElement>()
const problem = computed(() => {
  const issue = generationIssue(props.item)
  if (issue) return issue
  return !src.value || broken.value === src.value ? '生成的图片暂时无法显示' : ''
})

async function loaded(event: Event) {
  if (!waiting.value) return
  const image = event.currentTarget as HTMLImageElement
  try {
    await image.decode()
    if (image.isConnected) decoded.value = image
  } catch {
    if (image.isConnected) broken.value = src.value
  }
}

function finishReveal() {
  waiting.value = false
  decoded.value = undefined
}
</script>

<template>
  <div class="generation" :class="{ revealing: decoded }">
    <ImageLoading v-if="item.live || (waiting && !problem)" :image="decoded" @done="finishReveal" />
    <div v-else-if="problem" role="status" class="row unavailable"><ImageOff :size="17" />{{ problem }}</div>
    <button
      v-if="!item.live && !problem"
      class="artwork"
      :class="{ pending: waiting && !decoded }"
      title="查看生成图片"
      @click="preview = src"
    >
      <img :key="src" :src="src" alt="生成的图片" decoding="async" @load="loaded" @error="broken = src" />
      <span aria-hidden="true"><Maximize2 :size="16" /></span>
    </button>
  </div>
</template>

<style scoped>
.generation {
  max-width: min(100%, 460px);
  margin: 6px 0 14px;
}
.generation.revealing {
  position: relative;
  width: fit-content;
}
.artwork {
  position: relative;
  overflow: hidden;
  border-radius: var(--radius-card);
  background: var(--side);
  border: 1px solid var(--edge);
  width: fit-content;
  max-width: 100%;
  cursor: zoom-in;
}
.artwork.pending {
  display: none;
}
.artwork img {
  display: block;
  max-width: 100%;
  max-height: min(58vh, 520px);
  object-fit: contain;
}
.artwork span {
  position: absolute;
  z-index: 1;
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
</style>
