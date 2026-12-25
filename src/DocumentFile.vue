<script setup lang="ts">
import { FileSpreadsheet, FileText, Globe, Presentation, Image } from 'lucide-vue-next'
import { isPreviewImage } from './fileRefs'
import { isHtml } from './turnChanges'
import OpenDocumentButton from './OpenDocumentButton.vue'

defineProps<{ cwd: string; path: string; deleted?: boolean; undone?: boolean }>()
</script>

<template>
  <div
    class="document-file row"
    :data-source-root="cwd"
    :data-open-file="!deleted && !undone ? path : undefined"
  >
    <FileSpreadsheet v-if="/\.xlsx?$/i.test(path)" class="excel" :size="16" />
    <Presentation v-else-if="/\.pptx?$/i.test(path)" class="slides" :size="16" />
    <Globe v-else-if="isHtml(path)" class="web" :size="16" />
    <Image v-else-if="isPreviewImage(path)" :size="16" />
    <FileText v-else :class="/\.pdf$/i.test(path) ? 'pdf' : 'word'" :size="16" />
    <bdi class="truncate" :title="path">{{ path }}</bdi>
    <span class="subtle ml" v-if="deleted && !undone">已删除</span>
    <OpenDocumentButton v-else-if="!undone" class="ml" :cwd="cwd" :path="path" />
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
.word,
.web {
  color: var(--blue);
}
.slides {
  color: var(--amber);
}
.excel {
  color: var(--green);
}
.pdf {
  color: var(--red);
}
</style>
