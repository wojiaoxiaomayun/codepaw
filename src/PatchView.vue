<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { ArrowUp, ArrowDown, Columns2, Rows2, FileDiff, FileCode2, LoaderCircle } from 'lucide-vue-next'
import { changeNames, parsePatch, type GitFile, type GitPatch } from './git'

const props = defineProps<{
  file: GitFile
  patch?: GitPatch
  error?: string
  source: string
  dest: string
}>()
const split = ref(true)
const scroll = ref<HTMLElement>()
const visible = ref(600)
const diff = computed(() => parsePatch(props.patch?.text || '', split.value))
const current = ref(0)
watch([() => props.patch, split], () => {
  current.value = 0
  visible.value = 600
  scroll.value?.scrollTo(0, 0)
})
function onScroll() {
  const box = scroll.value
  if (!box) return
  if (box.scrollTop + box.clientHeight > box.scrollHeight - 400) visible.value += 600
  let index = 0
  for (const [i, el] of box.querySelectorAll<HTMLElement>('.hunk').entries()) {
    if (el.offsetTop > box.scrollTop + 18) break
    index = i
  }
  current.value = index
}
async function jump(direction: number) {
  const n = diff.value.hunks
  const target = (current.value + direction + n) % n
  let seen = -1
  const row = diff.value.rows.findIndex((r) => r.heading && ++seen === target)
  visible.value = Math.max(visible.value, row + 600)
  await nextTick()
  const el = scroll.value?.querySelectorAll<HTMLElement>('.hunk')[target]
  if (el && scroll.value) scroll.value.scrollTop = el.offsetTop
  current.value = target
}
</script>

<template>
  <section class="git-diff" aria-label="文件差异">
    <div class="diff-tools row">
      <FileCode2 :size="16" class="subtle" />
      <strong class="truncate" dir="rtl" :title="file.path"><bdi>{{ file.path }}</bdi></strong>
      <template v-if="diff.hunks">
        <span class="plus">+{{ diff.additions }}</span
        ><span class="minus">−{{ diff.deletions }}</span>
      </template>
      <div class="ml row diff-actions">
        <template v-if="diff.hunks > 1">
          <small>{{ current + 1 }} / {{ diff.hunks }}</small>
          <button class="icon" title="上一处差异" @click="jump(-1)"><ArrowUp /></button>
          <button class="icon" title="下一处差异" @click="jump(1)"><ArrowDown /></button>
        </template>
        <button class="icon" :title="split ? '切换为单列对比' : '切换为并排对比'" @click="split = !split">
          <Rows2 v-if="split" /><Columns2 v-else />
        </button>
      </div>
    </div>
    <div class="sides" :class="{ single: !split }">
      <div class="truncate" :title="file.from || file.path">
        {{ source }}<span v-if="file.from"> · {{ file.from }}</span
        ><span v-if="!split"> → {{ dest }}</span>
      </div>
      <div v-if="split" class="truncate">{{ dest }} · {{ changeNames[file.kind] }}</div>
    </div>
    <pre v-if="!error && patch?.properties" class="properties meta scroll">{{ patch.properties }}</pre>
    <div v-if="error" class="placeholder"><FileDiff />{{ error }}</div>
    <div v-else-if="!patch" class="placeholder"><LoaderCircle class="spin" />正在读取差异…</div>
    <div v-else-if="patch.note" class="placeholder"><FileDiff />{{ patch.note }}</div>
    <div v-else-if="!diff.hunks" class="meta scroll">
      <pre>{{ patch.text || (file.kind === '?' ? '新增空文件' : '未检测到文本差异') }}</pre>
    </div>
    <div v-else class="code scroll" :class="{ multiple: diff.hunks > 1 }" ref="scroll" @scroll="onScroll">
      <template v-for="(row, i) in diff.rows.slice(0, visible)" :key="i">
        <div v-if="row.heading" class="hunk">{{ row.heading }}</div>
        <div v-else class="diff-row" :class="{ single: !split }">
          <div
            v-for="(line, j) in split ? [row.left, row.right] : [row.left || row.right]"
            :key="j"
            :class="[
              'cell',
              !line ? 'gap' : line.sign === '+' ? 'insert' : line.sign === '-' ? 'delete' : '',
            ]"
          >
            <template v-if="line">
              <span class="ln">{{ split ? line.number : row.left?.number }}</span>
              <span v-if="!split" class="ln">{{ row.right?.number }}</span>
              <span class="sign">{{ line.sign }}</span>
              <code v-if="line.highlight"
                >{{ line.text.slice(0, line.highlight[0])
                }}<mark>{{ line.text.slice(...line.highlight) }}</mark
                >{{ line.text.slice(line.highlight[1]) }}</code
              >
              <code v-else>{{ line.text }}</code>
            </template>
          </div>
        </div>
      </template>
      <div v-if="patch.text.includes('\\ No newline at end of file')" class="eof">文件末尾缺少换行符</div>
    </div>
  </section>
</template>

<style scoped>
.git-diff {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  container-type: inline-size;
  background: var(--bg);
}
.diff-tools {
  min-height: 46px;
  padding: 0 13px;
  border-bottom: 1px solid var(--border);
  font-size: 13px;
  gap: 7px;
}
.diff-tools strong {
  font-weight: 550;
  text-align: left;
}
.diff-tools span {
  font-variant-numeric: tabular-nums;
  font-size: 12px;
}
.diff-actions {
  gap: var(--item-gap);
  color: var(--muted);
  flex-shrink: 0;
}
.diff-actions small {
  margin-right: 5px;
}
.sides,
.diff-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.single {
  grid-template-columns: minmax(0, 1fr);
}
.sides {
  font-size: 12px;
  color: var(--muted);
  background: var(--side);
  border-bottom: 1px solid var(--border);
}
.sides div {
  padding: 7px 14px;
}
.sides div + div,
.cell + .cell {
  border-left: 1px solid var(--edge);
}
.placeholder {
  margin: auto;
  text-align: center;
  display: grid;
  justify-items: center;
  gap: 12px;
  color: var(--muted);
  padding: 20px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.code,
.meta {
  font:
    13px/1.68 'Cascadia Mono',
    Consolas,
    monospace;
  position: relative;
  tab-size: 4;
  overflow-anchor: none;
}
.meta {
  padding: 14px;
  color: var(--muted);
}
.properties {
  max-height: 30%;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--border);
}
.meta pre,
.cell code {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
}
.code {
  flex: 1;
  padding-bottom: 20px;
}
.code.multiple::after {
  content: '';
  display: block;
  height: calc(100% - 50px);
}
.hunk,
.eof {
  background: color-mix(in srgb, var(--blue) 9%, var(--bg));
  color: var(--blue);
  padding: 4px 13px;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.cell {
  min-width: 0;
  display: flex;
  padding: 0 6px 0 0;
  color: var(--normal);
  min-height: 1.68em;
}
.ln,
.sign {
  user-select: none;
  text-align: right;
  font-size: 12px;
  color: var(--dim);
  width: 4.8ch;
  flex: none;
  line-height: inherit;
}
.sign {
  text-align: center;
  width: 2.5ch;
  color: var(--line);
  font-weight: bold;
}
.cell code {
  min-width: 0;
}
.gap {
  background: repeating-linear-gradient(-45deg, transparent 0 5px, var(--border) 5px 6px);
}
.insert {
  --line: var(--green);
}
.delete {
  --line: var(--red);
}
.insert,
.delete {
  background: color-mix(in srgb, var(--line) 13%, var(--bg));
  color: var(--text);
}
mark {
  background: color-mix(in srgb, var(--line) 26%, transparent);
  color: inherit;
  border-radius: var(--radius-detail);
}
@container (max-width:520px) {
  .diff-tools {
    padding: 0 6px;
    gap: 4px;
  }
  .diff-tools > svg,
  .diff-actions small {
    display: none;
  }
  .code {
    font-size: 12px;
  }
  .ln {
    width: 3.6ch;
    font-size: 11px;
  }
  .sign {
    width: 1.6ch;
  }
  .diff-tools .icon {
    width: 24px;
  }
}
</style>
