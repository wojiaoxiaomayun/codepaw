<script setup lang="ts">
import { ref } from 'vue'
import { ExternalLink, FileSpreadsheet, FileText, LoaderCircle } from 'lucide-vue-next'
import { call } from 'mygo-runtime'
import { message, toast } from './board'

const props = defineProps<{ cwd: string; path: string; deleted?: boolean; undone?: boolean }>()
const opening = ref(false)

async function open() {
  if (opening.value) return
  opening.value = true
  try {
    await call('Board.OpenDocument', props.cwd, props.path)
  } catch (error) {
    toast('无法打开文档 · ' + message(error))
  } finally {
    opening.value = false
  }
}
</script>

<template>
  <div class="document-file row">
    <FileSpreadsheet v-if="/\.xlsx?$/i.test(path)" class="excel" :size="16" />
    <FileText v-else :class="/\.pdf$/i.test(path) ? 'pdf' : 'word'" :size="16" />
    <bdi class="truncate" :title="path">{{ path }}</bdi>
    <span class="subtle ml" v-if="deleted && !undone">已删除</span>
    <button
      v-else-if="!undone"
      class="open-document ml"
      :title="'用系统默认应用打开 · ' + path"
      :aria-label="'打开 ' + path"
      :disabled="opening"
      @click="open"
    >
      <LoaderCircle v-if="opening" class="spin" :size="13" /><ExternalLink v-else :size="13" />打开
    </button>
  </div>
</template>

<style scoped>
.document-file {
  min-width: 0;
  flex: 1;
  min-height: 38px;
  padding: 4px 8px 4px 12px;
  font-size: 13px;
  color: var(--text);
}
.document-file bdi {
  direction: rtl;
  unicode-bidi: plaintext;
}
.word {
  color: var(--blue);
}
.excel {
  color: var(--green);
}
.pdf {
  color: var(--red);
}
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
