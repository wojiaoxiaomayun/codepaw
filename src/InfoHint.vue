<script setup lang="ts">
import { useId } from 'vue'
import { Info } from 'lucide-vue-next'
import { toggleHint } from './tooltip'

defineProps<{ label: string; text: string; descriptionId?: string }>()
const id = useId()
</script>

<template>
  <button
    type="button"
    class="info-hint"
    :aria-label="label + '说明'"
    :aria-describedby="descriptionId || id"
    aria-pressed="false"
    :data-tooltip="text"
    @click.stop="toggleHint($event.currentTarget as HTMLElement)"
  >
    <Info :size="14" aria-hidden="true" />
    <span hidden :id="descriptionId || id">{{ text }}</span>
  </button>
</template>

<style scoped>
button.info-hint {
  display: inline-flex;
  vertical-align: middle;
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 50%;
  color: var(--muted);
}
button.info-hint:is(:hover, :focus-visible, [aria-pressed='true']) {
  color: var(--accent);
  background: var(--selected);
}
</style>
