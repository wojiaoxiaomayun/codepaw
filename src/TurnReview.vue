<script setup lang="ts">
import { computed, onMounted, ref, watch, nextTick } from 'vue'
import { FileDiff, X } from 'lucide-vue-next'
import { changeNames } from './git'
import { reviewSummary, type EditSummary } from './turnChanges'
import PatchView from './PatchView.vue'

const props = defineProps<{ edits: EditSummary; path?: string }>()
defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const path = ref(props.path)
const review = computed(() => reviewSummary(props.edits))
const files = computed(() => review.value.files)
const file = computed(() => files.value.find((f) => f.path === path.value) || files.value[0])
function reveal() {
  dialog.value
    ?.querySelector('[aria-current="true"]')
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
onMounted(() => {
  dialog.value?.showModal()
  reveal()
})
watch(
  () => file.value?.path,
  (path) => (path ? nextTick(reveal) : dialog.value?.close()),
)
</script>

<template>
  <dialog
    class="turn-review"
    ref="dialog"
    aria-label="本轮文件变更"
    @close="$emit('close')"
    @click.self="dialog?.close()"
  >
    <header class="row">
      <FileDiff :size="18" class="subtle" />
      <h2>本轮变更</h2>
      <span class="summary">{{ files.length }} 个文件{{ edits.cumulative ? ' · 累计' : '' }}</span>
      <span class="plus">+{{ review.additions }}</span>
      <span class="minus">-{{ review.deletions }}</span>
      <button class="icon ml" title="关闭变更" autofocus @click="dialog?.close()"><X /></button>
    </header>
    <div v-if="file" class="review-content">
      <div class="file-nav item-list scroll" aria-label="已编辑的文件">
        <button
          v-for="f in files"
          :key="f.path"
          :aria-current="file.path === f.path"
          :title="f.from ? f.from + ' → ' + f.path : f.path"
          @click="path = f.path"
        >
          <span class="truncate" dir="rtl"
            ><bdi>{{ f.path }}</bdi></span
          >
          <span class="row">
            {{ changeNames[f.kind] }}
            <span class="plus">+{{ f.additions }}</span>
            <span class="minus">-{{ f.deletions }}</span>
          </span>
        </button>
      </div>
      <PatchView :key="file.path" :file="file" :patch="file.patch" source="修改前" dest="修改后" />
    </div>
  </dialog>
</template>

<style scoped>
.turn-review {
  width: min(1250px, 95vw);
  height: min(900px, 89vh);
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  overflow: hidden;
}
.turn-review[open] {
  display: flex;
  flex-direction: column;
}
header {
  border-bottom: 1px solid var(--border);
  min-height: 51px;
  padding: 0 13px 0 16px;
  gap: 7px;
}
.summary {
  margin-left: 6px;
  color: var(--muted);
}
.review-content {
  display: grid;
  grid-template-columns: clamp(195px, 22%, 285px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
}
.file-nav {
  gap: 6px;
  scroll-padding: 8px;
  padding: 8px;
  border-right: 1px solid var(--border);
}
.file-nav button {
  padding: 9px;
  width: 100%;
  align-items: flex-start;
  flex-direction: column;
  gap: 5px;
  color: var(--normal);
}
.file-nav button[aria-current='true'] {
  background: var(--highlight);
  color: var(--text);
}
.file-nav .truncate {
  text-align: left;
  max-width: 100%;
}
.file-nav .row {
  font-size: 12px;
  color: var(--muted);
  gap: 6px;
}
@media (max-width: 760px) {
  .review-content {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }
  .file-nav {
    display: flex;
    border-right: none;
    border-bottom: 1px solid var(--border);
    padding: 6px 8px;
  }
  .file-nav button {
    width: auto;
    max-width: 60vw;
    flex: none;
    padding: 6px 9px;
  }
}
</style>
