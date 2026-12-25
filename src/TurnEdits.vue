<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, FileDiff, Undo2 } from 'lucide-vue-next'
import { call } from 'mygo-runtime'
import { message, toast, type Item } from './board'
import { reviewSummary, type EditSummary, type EditedFile } from './turnChanges'
import { ruleFor, showDiff } from './fileRules'
import DocumentFile from './DocumentFile.vue'
import OpenDocumentButton from './OpenDocumentButton.vue'

const props = defineProps<{ edits: EditSummary; cwd: string; expanded: boolean; undo?: Item['undo'] }>()
defineEmits<{ toggle: []; review: [path: string] }>()
const limit = 3
const confirm = ref<HTMLDialogElement>()
const chosen = ref<EditedFile[]>([])
const error = ref('')
const remaining = computed(() => props.edits.files.filter((f) => !props.undo?.done.includes(f.path)))
const review = computed(() => reviewSummary(props.edits))
const firstDiff = computed(() => review.value.files[0])
function paths(file: EditedFile) {
  return file.from ? [file.from, file.path] : [file.path]
}
function canUndo(file: EditedFile) {
  return paths(file).every((p) => props.undo?.paths.includes(p))
}
function ask(files: EditedFile[]) {
  chosen.value = files
  error.value = ''
  confirm.value?.showModal()
}
async function restore() {
  const undo = props.undo
  if (!undo || undo.busy) return
  undo.busy = true
  try {
    await call('Board.Undo', undo.id, chosen.value.flatMap(paths))
    undo.done.push(...chosen.value.map((f) => f.path))
    confirm.value?.close()
    toast('已撤销 ' + chosen.value.length + ' 个文件的修改')
  } catch (e) {
    error.value = message(e)
  } finally {
    undo.busy = false
  }
}
</script>

<template>
  <section class="turn-edits" aria-label="本轮文件变更" :data-source-root="cwd">
    <div class="edit-heading row">
      <div class="symbol"><FileDiff :size="19" /></div>
      <div>
        <strong>已编辑 {{ edits.files.length }} 个文件</strong>
        <div v-if="firstDiff" class="totals row">
          <span class="plus">+{{ review.additions }}</span>
          <span class="minus">-{{ review.deletions }}</span>
          <span v-if="edits.cumulative" title="同一文件的多次编辑按记录累计">累计</span>
        </div>
      </div>
      <span class="ml" />
      <button
        v-if="undo && remaining.length"
        class="plain undo-all"
        :title="remaining.every(canUndo) ? '撤销本轮剩余变更' : '部分文件缺少快照，请逐个撤销'"
        :disabled="undo.busy || !remaining.every(canUndo)"
        @click="ask(remaining)"
      >
        <Undo2 :size="14" />撤销
      </button>
      <span v-else-if="undo" class="subtle">已撤销</span>
      <button v-if="firstDiff" class="secondary" @click="$emit('review', firstDiff.path)">查看变更</button>
    </div>
    <div class="edit-list item-list scroll">
      <div
        class="row edit-line"
        v-for="file in expanded ? edits.files : edits.files.slice(0, limit)"
        :key="file.path"
      >
        <DocumentFile
          v-if="!showDiff(file.path)"
          :cwd="cwd"
          :path="file.path"
          :deleted="file.kind === 'D'"
          :undone="undo?.done.includes(file.path)"
        />
        <button
          v-else
          class="edit-file"
          :data-open-file="file.kind !== 'D' && !undo?.done.includes(file.path) ? file.path : undefined"
          :title="file.from ? file.from + ' → ' + file.path : file.path"
          @click="$emit('review', file.path)"
        >
          <span class="truncate path"
            ><bdi
              >{{ file.path.slice(0, file.path.lastIndexOf('/') + 1)
              }}<b>{{ file.path.slice(file.path.lastIndexOf('/') + 1) }}</b></bdi
            ></span
          >
          <span class="plus ml">+{{ file.additions }}</span>
          <span class="minus">-{{ file.deletions }}</span>
        </button>
        <OpenDocumentButton
          v-if="
            showDiff(file.path) && ruleFor(file.path) && file.kind !== 'D' && !undo?.done.includes(file.path)
          "
          :cwd="cwd"
          :path="file.path"
        />
        <span v-if="undo?.done.includes(file.path)" class="subtle">已撤销</span>
        <button
          v-else-if="undo"
          class="icon undo-file"
          :disabled="undo.busy || !canUndo(file)"
          :title="canUndo(file) ? '撤销此文件 · ' + file.path : '没有可用快照'"
          @click="ask([file])"
        >
          <Undo2 />
        </button>
      </div>
    </div>
    <button
      v-if="edits.files.length > limit"
      class="more-edits"
      :aria-expanded="expanded"
      @click="$emit('toggle')"
    >
      {{ expanded ? '收起文件列表' : '再显示 ' + (edits.files.length - limit) + ' 个文件' }}
      <ChevronDown :size="15" />
    </button>
    <dialog ref="confirm" class="undo-dialog" @cancel="undo?.busy && $event.preventDefault()">
      <h3>撤销 {{ chosen.length }} 个文件的修改？</h3>
      <p>将恢复这些文件在本轮编辑前的内容。本轮新增的文件会被移除。若文件已有后续修改，整次撤销会停止。</p>
      <div class="scroll">
        <div v-for="f in chosen" :key="f.path">{{ f.from ? f.from + ' → ' : '' }}{{ f.path }}</div>
      </div>
      <p v-if="error" role="alert" class="minus">{{ error }}</p>
      <div class="row">
        <button class="secondary ml" :disabled="undo?.busy" @click="confirm?.close()">取消</button>
        <button class="primary" :disabled="undo?.busy" @click="restore">确认撤销</button>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.turn-edits {
  margin: 10px 0 14px;
  border: 1px solid var(--edge);
  border-radius: var(--radius-inset);
  overflow: hidden;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  background: var(--raised);
  container-type: inline-size;
}
.edit-heading {
  padding: 12px;
  gap: 10px;
  border-bottom: 1px solid var(--border);
}
.symbol {
  display: grid;
  place-items: center;
  width: 39px;
  height: 39px;
  flex: none;
  background: var(--bg);
  color: var(--muted);
  border-radius: var(--radius-button);
}
.edit-heading strong {
  font-size: 14px;
  font-weight: 600;
}
.totals {
  gap: 5px;
  font-size: 12px;
  color: var(--muted);
  margin-top: 4px;
}
.secondary {
  padding: 5px 9px;
  font-weight: 550;
  color: var(--text);
  border-radius: var(--radius-button);
}
.edit-list {
  background: var(--surface);
  max-height: min(44vh, 410px);
  padding: 5px 6px;
}
.edit-file,
.more-edits {
  border-radius: 0;
  width: 100%;
  padding: 0 12px;
  min-height: 35px;
  justify-content: flex-start;
  gap: 5px;
}
.edit-line {
  gap: var(--item-gap);
}
.edit-line .edit-file {
  border-radius: var(--radius-trigger);
  padding-inline: 6px;
  min-width: 0;
  flex: 1;
}
.edit-line .document-file {
  padding-inline: 6px;
}
.edit-line > .open-document {
  margin-right: 6px;
}
.edit-line .subtle,
.undo-file {
  margin-right: 1px;
  white-space: nowrap;
  font-size: 11px;
}
.undo-file svg {
  width: 14px;
  height: 14px;
}
.undo-all {
  font-size: 12px;
  padding: 5px;
}
.undo-dialog {
  width: min(440px, 90vw);
  padding: 20px;
  text-align: left;
  line-height: 1.6;
}
.undo-dialog p {
  margin: 12px 0;
  overflow-wrap: anywhere;
}
.undo-dialog .scroll {
  max-height: 32vh;
  margin-bottom: 16px;
  padding: 10px;
  background: var(--raised);
  overflow-wrap: anywhere;
}
.undo-dialog .ml {
  margin-left: auto;
}
.path {
  direction: rtl;
  text-align: left;
  color: var(--muted);
}
.path b {
  color: var(--text);
  font-weight: 550;
}
.more-edits {
  font-weight: 550;
  border-top: 1px solid var(--border);
}
.more-edits svg {
  color: var(--muted);
}
.more-edits[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
@container (max-width: 310px) {
  .symbol {
    display: none;
  }
  .edit-heading {
    flex-wrap: wrap;
    padding: 9px;
    gap: 5px;
  }
  .edit-heading strong {
    font-size: 13px;
  }
  .secondary {
    padding: 5px 7px;
    font-size: 12px;
  }
  .edit-line:has(> .open-document) {
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .edit-line:has(> .open-document) .edit-file {
    flex-basis: 100%;
  }
}
</style>
