<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileText,
  FolderOpen,
  FolderClosed,
  ListMinus,
  ListPlus,
  Minus,
  Plus,
  Undo2,
} from 'lucide-vue-next'
import { changeNames, fileKey, fileTree, type GitFile } from './git'

const props = defineProps<{
  files: GitFile[]
  staged: boolean
  selected: string
  disabled: boolean
  batchCount: number
  conflicts?: boolean
  locked?: boolean
  allowDiscard: boolean
  filtered: boolean
}>()
const emit = defineEmits<{
  select: [file: GitFile]
  stage: [file: GitFile]
  discard: [files: GitFile[]]
  context: [event: MouseEvent | KeyboardEvent, path: string]
  batch: []
}>()
const discardable = computed(() => props.files.filter((file) => file.discardable))
const folded = reactive(new Set<string>())
const expanded = ref(true)
const limit = ref(350)
const rows = computed(() => fileTree(props.files, folded, props.staged ? 'index' : 'work'))
function context(event: MouseEvent | KeyboardEvent, row: (typeof rows.value)[number]) {
  if (!props.disabled && !props.conflicts && !props.locked && !row.file?.blocked)
    emit('context', event, row.path)
}
function toggle(key: string) {
  if (folded.has(key)) folded.delete(key)
  else folded.add(key)
}
function title(f: GitFile) {
  return (f.from ? f.from + ' → ' : '') + f.path + ' · ' + (f.blocked || changeNames[f.kind])
}
</script>

<template>
  <section v-if="files.length" class="file-group item-list">
    <div class="tree-header row">
      <button class="tree-heading" :aria-expanded="expanded" @click="expanded = !expanded">
        <ChevronDown v-if="expanded" :size="15" /><ChevronRight v-else :size="15" />
        <span class="truncate" :class="{ red: conflicts }">{{
          conflicts ? '合并冲突' : staged ? '已暂存的更改' : '更改'
        }}</span>
        <span class="count">{{ files.length }}</span>
      </button>
      <button
        v-if="allowDiscard && discardable.length"
        class="plain batch discard"
        :disabled="disabled"
        :title="
          '撤销' + (filtered ? '筛选结果中的' : '全部') + '未暂存更改 · ' + discardable.length + ' 个文件'
        "
        @click="emit('discard', discardable)"
      >
        <Undo2 :size="15" />{{ filtered ? '撤销筛选项' : '全部撤销' }}
      </button>
      <button
        v-if="!conflicts && !locked"
        class="plain batch"
        :class="staged ? 'unstage-all' : 'stage-all'"
        :disabled="disabled || !batchCount"
        :title="
          staged
            ? '取消暂存 ' + batchCount + ' 个文件，保留工作区修改'
            : '暂存 ' + batchCount + ' 个文件，包含未跟踪文件'
        "
        @click="emit('batch')"
      >
        <ListMinus v-if="staged" :size="15" /><ListPlus v-else :size="15" />
        {{ staged ? '全部取消暂存' : '全部暂存' }}
      </button>
    </div>
    <template v-if="expanded">
      <div
        v-for="row in rows.slice(0, limit)"
        :key="row.key"
        class="tree-row row"
        :class="{ active: row.key === selected }"
        :style="{ paddingLeft: 8 + Math.min(6, row.depth) * 13 + 'px' }"
        @contextmenu.prevent.stop="context($event, row)"
        @keydown.shift.f10.prevent.stop="context($event, row)"
      >
        <button
          v-if="!row.file"
          class="tree-dir"
          :aria-expanded="!folded.has(row.key)"
          @click="toggle(row.key)"
        >
          <ChevronRight v-if="folded.has(row.key)" :size="13" /><ChevronDown v-else :size="13" />
          <FolderClosed v-if="folded.has(row.key)" :size="15" /><FolderOpen v-else :size="15" />
          <span class="truncate">{{ row.name }}</span>
        </button>
        <template v-else>
          <button
            class="tree-file"
            :aria-pressed="selected === row.key"
            :title="title(row.file)"
            @click="emit('select', row.file)"
          >
            <FileText v-if="/\.(md|txt|log)$/i.test(row.name)" :size="15" /><FileCode2 v-else :size="15" />
            <span class="truncate">{{ row.name }}</span>
            <b :class="'type-' + row.file.kind" class="ml">{{
              row.file.kind === '?' ? 'U' : row.file.kind === 'U' ? '!' : row.file.kind
            }}</b>
          </button>
          <button
            v-if="allowDiscard && row.file.discardable"
            class="icon stage discard"
            :title="'撤销未暂存更改 · ' + row.file.path"
            :disabled="disabled"
            @click="emit('discard', [row.file])"
          >
            <Undo2 />
          </button>
          <button
            v-if="!row.file.blocked && !locked"
            class="icon stage"
            :title="(staged ? '取消暂存' : '暂存更改') + ' · ' + row.file.path"
            :disabled="disabled"
            @click="emit('stage', row.file)"
          >
            <Minus v-if="staged" /><Plus v-else />
          </button>
        </template>
      </div>
      <button v-if="rows.length > limit" class="plain" @click="limit += 350">显示更多文件</button>
    </template>
  </section>
</template>
<style scoped>
.file-group {
  container-type: inline-size;
  padding: 5px 7px 4px;
}
.file-group + .file-group {
  border-top: 1px solid var(--border);
  margin-top: 5px;
}
.tree-header {
  gap: var(--item-gap);
}
.batch {
  flex: none;
  font-size: 12px;
  color: var(--accent);
  padding: 5px 4px;
  gap: 4px;
}
@container (max-width: 250px) {
  .batch svg {
    display: none;
  }
}
.tree-heading,
.tree-row {
  width: 100%;
  border-radius: 6px;
  min-height: 30px;
  font-size: 13px;
}
.tree-heading {
  flex: 1;
  min-width: 0;
  justify-content: flex-start;
  font-weight: 600;
  padding: 5px 2px 5px 4px;
  gap: 4px;
}
.tree-row {
  gap: var(--item-gap);
  padding-right: 3px;
  color: var(--normal);
}
.tree-row:hover {
  background: var(--hover);
}
.tree-row.active {
  background: var(--highlight);
  color: var(--text);
}
.tree-file,
.tree-dir {
  flex: 1;
  min-width: 0;
  padding: 5px 2px;
  justify-content: flex-start;
  gap: 6px;
}
.tree-row .tree-file:hover,
.tree-row .tree-dir:hover {
  background: transparent;
}
.tree-dir svg {
  color: var(--muted);
}
.tree-file {
  padding-left: 12px;
}
.tree-file svg {
  color: var(--blue);
}
.tree-file b {
  font:
    600 12px Consolas,
    monospace;
  color: var(--green);
}
.tree-file .type-M,
.tree-file .type-T {
  color: var(--amber);
}
.tree-file .type-D,
.tree-file .type-U {
  color: var(--red);
}
.tree-file .type-R {
  color: var(--blue);
}
.stage {
  width: 22px;
  height: 22px;
}
.stage:hover:not(:disabled) {
  background: var(--edge);
}
.stage svg {
  width: 15px;
}
.tree-row .discard,
.tree-header .discard {
  color: var(--muted);
}
.discard:hover:not(:disabled) {
  color: var(--red);
  background: color-mix(in srgb, var(--red) 10%, transparent);
}
</style>
