<script setup lang="ts">
import { computed } from 'vue'
import { Copy, Link2, MessageSquare, Pencil, X } from 'lucide-vue-next'
import { threadIdFromUrl } from './fileRefs'
import { openContentLink } from './threadReferences'
import { copy } from './messageActions'

const props = defineProps<{ url: string; editable?: boolean }>()
const threadId = computed(() => threadIdFromUrl(props.url))
defineEmits<{ edit: []; remove: [] }>()
</script>

<template>
  <span class="url-block">
    <button
      type="button"
      class="url-open"
      role="link"
      :aria-label="threadId ? '打开会话 ' + threadId : '打开链接 ' + url"
      :data-tooltip="threadId ? '在 CodePaw 中打开会话 ' + threadId : url"
      @click="openContentLink(url)"
    >
      <MessageSquare v-if="threadId" :size="15" />
      <Link2 v-else :size="15" />
      <span class="truncate" dir="ltr">{{ url.replace(/^https?:\/\//i, '') }}</span>
    </button>
    <template v-if="editable">
      <button
        type="button"
        class="url-action"
        title="编辑链接"
        aria-label="编辑链接"
        aria-haspopup="dialog"
        @click="$emit('edit')"
      >
        <Pencil :size="13" />
      </button>
      <button
        type="button"
        class="url-action"
        title="移除链接"
        aria-label="移除链接"
        @click="$emit('remove')"
      >
        <X :size="14" />
      </button>
    </template>
    <button
      v-else
      type="button"
      class="url-action"
      title="复制链接"
      aria-label="复制链接"
      @click="copy(url, '链接')"
    >
      <Copy :size="13" />
    </button>
  </span>
</template>

<style scoped>
.url-block {
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
  gap: var(--item-gap);
  margin: 2px 3px;
  padding: 1px;
  max-width: min(320px, 100% - 6px);
  border-radius: var(--radius-trigger);
  border: 1px solid color-mix(in srgb, var(--blue) 28%, var(--border));
  background: color-mix(in srgb, var(--blue) 9%, var(--surface));
  color: var(--blue);
}
.url-block button {
  height: 23px;
  border-radius: var(--radius-chip);
}
.url-open {
  min-width: 0;
  gap: 6px;
  padding: 0 4px 0 6px;
  font-size: var(--type-label);
  font-weight: 500;
}
.url-action {
  flex: none;
  width: 23px;
  color: var(--muted);
}
.url-block button:is(:hover, :focus-visible) {
  color: var(--text);
  background: color-mix(in srgb, var(--blue) 14%, var(--surface));
}
</style>
