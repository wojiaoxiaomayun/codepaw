<script setup lang="ts">
import { inject, ref, watch, type Ref } from 'vue'
import { Copy, Maximize2 } from 'lucide-vue-next'
import { renderDiagram, type DiagramImage } from './diagrams'
import { preview } from './draft'
import { copy } from './messageActions'

const props = defineProps<{ source: string }>()
const light = inject<Ref<boolean>>('light')!
const image = ref<DiagramImage>()
const failed = ref(false)
const showCode = ref(false)
watch(
  [() => props.source, light],
  async ([source, theme], [previous], onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    if (source !== previous) showCode.value = false
    image.value = undefined
    failed.value = false
    try {
      const result = await renderDiagram(source, theme, controller.signal)
      if (!controller.signal.aborted) image.value = result
    } catch {
      if (!controller.signal.aborted) failed.value = true
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="diagram-block">
    <div class="row diagram-toolbar">
      <span v-if="failed" role="status">图表渲染失败，已显示源码</span>
      <div v-else class="segments">
        <button :aria-pressed="!showCode" :class="{ chosen: !showCode }" @click="showCode = false">
          图表
        </button>
        <button :aria-pressed="showCode" :class="{ chosen: showCode }" @click="showCode = true">源码</button>
      </div>
      <button v-if="image && !showCode" class="icon ml" title="放大查看" @click="preview = image.url">
        <Maximize2 />
      </button>
      <button class="icon" :class="{ ml: showCode || !image }" title="复制代码" @click="copy(source, '代码')">
        <Copy />
      </button>
    </div>
    <pre v-if="showCode || failed"><code>{{ source }}</code></pre>
    <button v-else-if="image" class="diagram-view" @click="preview = image.url" aria-label="预览图表">
      <img :src="image.url" :width="image.width" alt="Mermaid 图表" />
    </button>
    <div v-else class="centered" role="status">正在绘制图表…</div>
  </div>
</template>

<style scoped>
.diagram-block {
  margin: 8px 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-button);
  color: var(--muted);
  font-size: 12px;
  overflow: hidden;
}
.diagram-toolbar {
  padding: 5px 9px;
  gap: 4px;
  background: var(--code);
  border-bottom: 1px solid var(--border);
}
.diagram-toolbar .segments {
  border: 0;
  background: none;
  padding: 0;
}
.diagram-toolbar .segments button {
  padding: 2px 10px;
}
.diagram-block pre {
  margin: 0;
  border-radius: 0;
}
.diagram-view,
.diagram-view:hover {
  width: 100%;
  padding: 12px;
  cursor: zoom-in;
  background: var(--surface);
}
.diagram-view img {
  max-width: 100%;
  max-height: min(65vh, 640px);
  object-fit: contain;
}
</style>
