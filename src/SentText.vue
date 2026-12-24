<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, Eye } from 'lucide-vue-next'
import { nameOf } from './board'
import { mentionsIn, rangeSuffix } from './fileRefs'
import { longText } from './textPreview'

const props = defineProps<{ text: string; expanded: boolean }>()
defineEmits<{ toggle: [] }>()

// Treat each chip as one object when folding long messages. Even a very long
// path stays intact, and the original prompt is still used for copy and resend.
const message = computed(() => {
  let text = ''
  let offset = 0
  const files = mentionsIn(props.text).map((file) => {
    text += props.text.slice(offset, file.from)
    const index = text.length
    text += '\uFFFC'
    offset = file.to
    return { ...file, index, suffix: rangeSuffix(file) }
  })
  text += props.text.slice(offset)
  return { text, files, summary: longText(text) }
})
const visible = computed(() => {
  const { text, files, summary } = message.value
  const folded = summary && !props.expanded
  const body = folded ? summary.excerpt : text
  const end = folded ? body.length - 1 : body.length
  const parts: (string | (typeof files)[number])[] = []
  let offset = 0
  for (const file of files) {
    if (file.index >= end) break
    if (offset < file.index) parts.push(body.slice(offset, file.index))
    parts.push(file)
    offset = file.index + 1
  }
  if (offset < body.length) parts.push(body.slice(offset))
  return parts
})
</script>

<template>
  <component :is="message.summary ? 'div' : 'span'" :class="{ 'long-message': message.summary }">
    <component
      :is="message.summary ? 'div' : 'span'"
      :class="message.summary && (expanded ? 'long-body scroll' : 'long-excerpt')"
      :tabindex="message.summary && expanded ? 0 : undefined"
    >
      <template v-for="(file, i) in visible" :key="i">
        <template v-if="typeof file === 'string'">{{ file }}</template>
        <span v-else class="file-block">
          <button
            type="button"
            class="paste-block source-link"
            :data-source="file.path"
            :data-line="file.line"
            :data-column="file.column"
            :data-end="file.end"
            :data-end-column="file.endColumn"
            :aria-label="'预览文件 ' + file.path + file.suffix"
          >
            <span class="truncate">{{ nameOf(file.path) }}</span>
            <span v-if="file.suffix" class="file-location">{{ file.suffix }}</span>
            <Eye :size="14" />
          </button>
        </span>
      </template>
    </component>
    <button v-if="message.summary" class="long-toggle" :aria-expanded="expanded" @click="$emit('toggle')">
      <span class="truncate">{{ message.summary.label }}</span>
      <span class="ml">{{ expanded ? '收起' : '展开全文' }}</span>
      <ChevronDown :size="14" />
    </button>
  </component>
</template>

<style scoped>
.file-block button.source-link {
  max-width: min(320px, 100% - 6px);
  padding: 2px 9px;
  font-size: 12px;
  line-height: 1.65;
  border-radius: var(--radius-trigger);
}
</style>
