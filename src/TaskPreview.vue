<script setup lang="ts">
import { computed } from 'vue'
import type { Session } from './board'
import { promptOnly, userImages } from './messageContent'
import { pastePreview } from './pastes'

const props = defineProps<{ s: Session }>()

// Render only the latest exchange. Do not mount a second Markdown stream or
// fetch more history just to display the thumbnail.
const question = computed(() => {
  const item = props.s.pending ?? props.s.items.findLast((i) => i.type === 'userMessage')
  if (!item && props.s.visibility === 'background' && !props.s.threadId) {
    const draft = props.s.draft
    return {
      text:
        '草稿 · ' +
        (pastePreview(draft.text, draft.pastes).trim() || draft.files[0]?.name || '').slice(0, 120),
      image: undefined,
    }
  }
  if (!item) return
  const image = userImages(item)[0]
  return {
    text: promptOnly(item).slice(0, 120) || (image ? (image.src ? '' : '图片附件') : '会话或文件引用'),
    image: image?.src,
  }
})

const answer = computed(() => {
  const { s } = props
  if (s.problem && !s.active) return s.problem.slice(0, 150)
  if (s.pending) return ''
  for (let i = s.items.length - 1; i >= 0; i--) {
    const item = s.items[i]
    if (item.type === 'userMessage') break
    if ((item.type === 'agentMessage' || item.type === 'plan') && item.text) {
      const snippet = s.active ? item.text.slice(-150) : item.text.slice(0, 150)
      return snippet
        .replace(/^(?:#{1,6}|[-*])\s+|\*\*|`+/gm, '')
        .replace(/\s+/g, ' ')
        .trim()
    }
  }
  return ''
})
</script>

<template>
  <span v-if="question || answer || s.active" class="exchange" aria-hidden="true">
    <span v-if="question" class="mini-question">
      <img v-if="question.image" :src="question.image" alt="" loading="lazy" />
      <span v-if="question.text" class="excerpt">{{ question.text }}</span>
    </span>
    <span v-if="answer" class="excerpt mini-answer">{{ answer }}</span>
    <span v-else-if="s.active" class="thinking"><i /><i /><i /></span>
  </span>
</template>

<style scoped>
.exchange {
  display: flex;
  flex-direction: column;
  gap: 7px;
  font-size: 11px;
  line-height: 1.45;
  white-space: normal;
  min-height: 75px;
  color: var(--muted);
}
.excerpt {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.mini-question {
  display: flex;
  align-self: flex-end;
  align-items: center;
  gap: 5px;
  max-width: 88%;
  background: var(--raised);
  color: var(--normal);
  padding: 4px 7px;
  border-radius: 8px 8px 2px 8px;
}
.mini-question img {
  width: 38px;
  height: 30px;
  object-fit: cover;
  border-radius: 4px;
}
.mini-answer {
  max-width: 96%;
}
.thinking {
  display: flex;
  gap: 3px;
  margin: 6px 0 0 2px;
  color: var(--dim);
}
.thinking i {
  width: 4px;
  height: 4px;
  background: currentColor;
  border-radius: 50%;
}
</style>
