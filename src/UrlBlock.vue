<script setup lang="ts">
import { Copy, Link2, X } from 'lucide-vue-next'
import { openBrowser } from './board'
import { copy } from './messageActions'

defineProps<{ url: string; removable?: boolean }>()
defineEmits<{ remove: [] }>()
</script>

<template>
  <span class="url-block">
    <button
      type="button"
      class="url-open"
      role="link"
      :aria-label="'打开链接 ' + url"
      :data-tooltip="url"
      @click="openBrowser(url)"
    >
      <Link2 :size="15" />
      <span class="truncate" dir="ltr">{{ url.replace(/^https?:\/\//i, '') }}</span>
    </button>
    <button
      v-if="removable"
      type="button"
      class="url-action"
      title="移除链接"
      aria-label="移除链接"
      @click="$emit('remove')"
    >
      <X :size="14" />
    </button>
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
