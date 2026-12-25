<script setup lang="ts">
import { computed, ref } from 'vue'
import { ExternalLink, LoaderCircle } from 'lucide-vue-next'
import { message, toast } from './board'
import { methodName, openExternalFile, ruleFor } from './fileRules'

const props = defineProps<{ cwd: string; path: string }>()
const opening = ref(false)
const rule = computed(() => ruleFor(props.path))

async function open() {
  if (opening.value || rule.value?.method === 'preview') return
  opening.value = true
  try {
    await openExternalFile(props.cwd, props.path)
  } catch (error) {
    toast('无法打开文档 · ' + message(error))
  } finally {
    opening.value = false
  }
}
</script>

<template>
  <button
    type="button"
    class="open-document"
    :data-open-file="path"
    :data-source="rule?.method === 'preview' ? path : undefined"
    :title="'用' + methodName(rule) + '打开 · ' + path"
    :aria-label="'打开 ' + path"
    :disabled="opening"
    @click="open"
  >
    <LoaderCircle v-if="opening" class="spin" :size="13" /><ExternalLink v-else :size="13" />打开
  </button>
</template>

<style scoped>
.open-document {
  flex: none;
  gap: 5px;
  padding: 4px 8px;
  border: 1px solid var(--edge);
  font-size: 12px;
  color: var(--normal);
  background: var(--raised);
}
</style>
