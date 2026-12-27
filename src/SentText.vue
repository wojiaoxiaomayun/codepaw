<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, Eye } from 'lucide-vue-next'
import { nameOf } from './board'
import { mentionsIn, rangeSuffix } from './fileRefs'
import { longText } from './textPreview'
import UrlBlock from './UrlBlock.vue'

const props = defineProps<{ text: string; expanded: boolean }>()
defineEmits<{ toggle: [] }>()

// Treat each chip as one object when folding long messages. Even a very long
// path stays intact, and the original prompt is still used for copy and resend.
const message = computed(() => {
  let text = ''
  let offset = 0
  const refs = mentionsIn(props.text).map((ref) => {
    text += props.text.slice(offset, ref.from)
    const index = text.length
    text += '\uFFFC'
    offset = ref.to
    return 'url' in ref ? { ...ref, index } : { ...ref, index, suffix: rangeSuffix(ref) }
  })
  text += props.text.slice(offset)
  return { text, refs, summary: longText(text) }
})
const visible = computed(() => {
  const { text, refs, summary } = message.value
  const folded = summary && !props.expanded
  const body = folded ? summary.excerpt : text
  const end = folded ? body.length - 1 : body.length
  const parts: (string | (typeof refs)[number])[] = []
  let offset = 0
  for (const ref of refs) {
    if (ref.index >= end) break
    if (offset < ref.index) parts.push(body.slice(offset, ref.index))
    parts.push(ref)
    offset = ref.index + 1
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
        <UrlBlock
          v-else-if="'url' in file"
          :url="file.url"
          :class="{ 'before-text': typeof visible[i + 1] === 'string' }"
        />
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
/* Leave room for punctuation immediately after a long link. */
.url-block.before-text {
  max-width: min(320px, 100% - 6px - 1.2em);
}
.file-block button.source-link {
  max-width: min(320px, 100% - 6px);
  padding: 2px 9px;
  font-size: 12px;
  line-height: 1.65;
  border-radius: var(--radius-trigger);
}
</style>
