<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { callWith } from 'mygo-runtime'
import { AlertTriangle, Check, GitMerge, LoaderCircle, RefreshCw, Undo2 } from 'lucide-vue-next'
import { message } from './board'
import type { GitConflict, GitStatus, Resolution } from './git'

const props = defineProps<{ repo: GitStatus; path: string; busy: boolean; edits: Map<string, string> }>()
const emit = defineEmits<{ resolve: [resolution: Resolution] }>()
const loading = ref(false)
const data = ref<GitConflict>()
const failure = ref('')
const result = ref('')
const editor = ref<HTMLTextAreaElement>()
const dialog = ref<HTMLDialogElement>()
const choice = ref<Resolution['choice']>('result')
const active = ref(0)
const edited = computed(() => !!data.value && result.value !== data.value.text)
const key = computed(() => props.path + '\n' + data.value?.stamp)
const leftName = computed(() =>
  props.repo.operation === 'MERGE_HEAD' ? '当前分支 · ' + props.repo.branch : '当前版本',
)
const marker = /^(?:<{7,}|>{7,}|\|{7,})(?:[ \t\r]|$)/m
// Work with the merge Git produced. Replacing one conflict keeps clean merges
// outside the markers intact, including when merge.conflictStyle=diff3.
const blocks = computed(() => {
  const parts = []
  const re = /^(<{7,})(?:[ \t][^\n]*)?\r?\n([\s\S]*?)^={7,}\r?\n([\s\S]*?)^>{7,}(?:[ \t][^\n]*)?(?:\r?\n|$)/gm
  for (const match of result.value.matchAll(re)) {
    const ours = match[2].split(/^\|{7,}(?:[ \t][^\n]*)?\r?\n/m)[0]
    parts.push({ start: match.index!, end: match.index! + match[0].length, ours, theirs: match[3] })
  }
  return parts
})
const current = computed(() => blocks.value[Math.min(active.value, blocks.value.length - 1)])
const labels = computed(() => ({
  result: props.repo.svn ? '保存并标记已解决' : '保存并暂存',
  worktree: data.value?.missing ? '确认删除并暂存' : '暂存工作区版本',
  ours: data.value?.oursDeleted ? '接受当前删除' : '采用当前文件',
  theirs: data.value?.theirsDeleted ? '接受传入删除' : '采用传入文件',
}))
let pending: AbortController | undefined
async function load() {
  pending?.abort()
  const job = (pending = new AbortController())
  loading.value = true
  failure.value = ''
  try {
    const next = await callWith<GitConflict>(
      props.repo.svn ? 'Board.SvnConflict' : 'Board.GitConflict',
      [props.repo.root, props.repo.version, props.path],
      { signal: job.signal },
    )
    if (job.signal.aborted) return
    if (data.value?.stamp === next.stamp) return
    if (edited.value && data.value?.stamp !== next.stamp) {
      failure.value = '文件已在外部更改。请先复制要保留的合并结果，再重新载入。'
      return
    }
    data.value = next
    result.value = props.edits.get(key.value) ?? next.text
    active.value = 0
  } catch (e) {
    if (!job.signal.aborted) failure.value = message(e)
  } finally {
    if (!job.signal.aborted) loading.value = false
  }
}
watch(
  () => props.repo,
  () => void load(),
  { immediate: true },
)
onUnmounted(() => pending?.abort())
watch(
  result,
  () => {
    if (edited.value) props.edits.set(key.value, result.value)
    else props.edits.delete(key.value)
    active.value = Math.max(0, Math.min(active.value, blocks.value.length - 1))
  },
  { flush: 'sync' },
)
function accept(side: 'ours' | 'theirs' | 'both') {
  const part = current.value
  if (!part) return
  const replacement = side === 'both' ? part.ours + part.theirs : part[side]
  result.value = result.value.slice(0, part.start) + replacement + result.value.slice(part.end)
}
function locate() {
  const part = current.value
  const el = editor.value
  if (!part || !el) return
  const offset = (index: number) => result.value.slice(0, index).replace(/\r\n/g, '\n').length
  el.focus()
  el.setSelectionRange(offset(part.start), offset(part.end), 'backward')
}
function reload() {
  if (data.value) result.value = data.value.text
  void load()
}
function ask(mode: Resolution['choice']) {
  choice.value = mode
  dialog.value?.showModal()
}
function resolve() {
  if (!data.value || props.busy || failure.value) return
  dialog.value?.close()
  emit('resolve', {
    path: props.path,
    stamp: data.value.stamp,
    choice: choice.value,
    text: choice.value === 'result' ? result.value : '',
  })
}
</script>

<template>
  <section class="conflict" aria-label="冲突处理">
    <div class="conflict-title row">
      <GitMerge :size="16" />
      <strong class="truncate" :title="path">{{ path }}</strong>
      <button
        class="icon ml"
        title="重新载入冲突文件"
        :disabled="busy || loading || (edited && !failure)"
        @click="reload"
      >
        <RefreshCw :size="15" :class="{ spin: loading }" />
      </button>
    </div>
    <div v-if="failure" class="warning row"><AlertTriangle :size="16" />{{ failure }}</div>
    <div v-if="!data && loading" class="waiting"><LoaderCircle class="spin" /></div>
    <div v-if="data" class="body scroll">
      <template v-if="current">
        <div class="block-tools row">
          <strong>冲突 {{ active + 1 }} / {{ blocks.length }}</strong>
          <button class="plain" :disabled="!active" @click="active--">上一处</button>
          <button class="plain" :disabled="active + 1 >= blocks.length" @click="active++">下一处</button>
          <button class="plain" title="在合并结果中选中这处冲突" @click="locate">定位</button>
          <button class="secondary ml" :disabled="busy" @click="accept('both')">保留双方</button>
        </div>
        <div class="versions">
          <div v-for="side in ['ours', 'theirs'] as const" :key="side" :class="side">
            <div class="version-head row">
              <span class="truncate">{{ side === 'ours' ? leftName : '传入版本' }}</span>
              <button class="plain ml" :disabled="busy" @click="accept(side)">
                {{ side === 'ours' ? '采用当前' : '采用传入' }}
              </button>
            </div>
            <pre class="scroll">{{ current[side] || '（空）' }}</pre>
          </div>
        </div>
      </template>
      <template v-else-if="data.note || !marker.test(data.text)">
        <div class="note">
          {{
            data.note ||
            (data.oursDeleted
              ? '当前分支已删除文件。'
              : data.theirsDeleted
                ? '传入版本已删除文件。'
                : '工作区里没有标准冲突标记。')
          }}
          可选择整个文件版本，或在外部处理后重新载入。
        </div>
        <div class="row whole">
          <button class="secondary" :disabled="busy || loading || !!failure" @click="ask('ours')">
            {{ labels.ours }}
          </button>
          <button class="secondary" :disabled="busy || loading || !!failure" @click="ask('theirs')">
            {{ labels.theirs }}
          </button>
        </div>
      </template>
      <template v-if="!data.note">
        <div class="result-head row">
          <strong>合并结果</strong>
          <span v-if="marker.test(result)" class="pending">仍有冲突标记</span>
          <span v-else class="ready">{{ repo.svn ? '可标记已解决' : '可暂存' }}</span>
          <button class="plain ml" :disabled="busy || !edited" @click="result = data.text">
            <Undo2 :size="14" />还原编辑
          </button>
        </div>
        <textarea
          ref="editor"
          aria-label="合并结果"
          spellcheck="false"
          :value="result"
          :readonly="busy"
          @input="result = ($event.target as HTMLTextAreaElement).value"
        />
      </template>
    </div>
    <div v-if="data && !(repo.svn && data.note)" class="footer row">
      <span class="truncate">只处理当前文件</span>
      <button
        class="primary ml"
        :disabled="busy || loading || !!failure || marker.test(result)"
        @click="ask(data.note ? 'worktree' : 'result')"
      >
        <Check :size="15" />{{ data.note ? labels.worktree : labels.result }}
      </button>
    </div>
    <dialog ref="dialog" @click.self="dialog?.close()">
      <div class="modal">
        <div class="modal-title row">
          <GitMerge :size="18" />
          <h3>{{ labels[choice] }}？</h3>
        </div>
        <p>{{ path }}</p>
        <p v-if="repo.svn">
          {{
            choice === 'result' ? '将合并结果写入工作副本' : '将用所选一侧的完整版本覆盖当前文件'
          }}，并标记冲突已解决。更改仍需勾选后提交。
        </p>
        <p v-else>
          {{
            choice === 'result'
              ? '将合并结果写入工作区并暂存。'
              : choice === 'worktree'
                ? '将当前工作区状态标记为已解决并暂存。'
                : '将用所选一侧的完整版本覆盖当前文件或接受该侧的删除，并暂存结果。'
          }}其他文件保持不变。
        </p>
        <div class="dialog-actions row">
          <button class="secondary ml" autofocus @click="dialog?.close()">取消</button>
          <button class="primary" :disabled="busy || !!failure" @click="resolve">
            确认{{ labels[choice] }}
          </button>
        </div>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.conflict {
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  container-type: inline-size;
  font-size: 13px;
  color: var(--normal);
}
.row {
  gap: 9px;
}
.conflict-title,
.footer {
  padding: 0 14px;
  min-height: 46px;
  border-bottom: 1px solid var(--border);
}
.conflict-title svg,
.pending,
.warning {
  color: var(--amber);
}
.ready {
  color: var(--green);
}
.warning,
.note {
  padding: 12px 14px;
  overflow-wrap: anywhere;
  line-height: 1.65;
}
.waiting {
  margin: auto;
}
.body {
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 0 14px 12px;
}
.body > * {
  flex-shrink: 0;
}
.note {
  padding: 16px 0;
}
.block-tools,
.result-head {
  min-height: 48px;
}
strong {
  font-weight: 600;
  color: var(--text);
}
.plain,
.secondary {
  font-size: 12px;
  padding: 5px 8px;
  gap: 5px;
}
.block-tools .plain {
  color: var(--accent);
}
.versions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border: 1px solid var(--edge);
  overflow: hidden;
  border-radius: var(--radius-option);
}
.ours {
  --tone: var(--blue);
}
.theirs {
  --tone: var(--green);
  border-left: 1px solid var(--edge);
}
.ours,
.theirs {
  background: color-mix(in srgb, var(--tone) 7%, var(--bg));
}
.version-head {
  color: var(--tone);
  font-size: 12px;
  background: color-mix(in srgb, var(--tone) 11%, transparent);
  padding: 4px 7px 4px 11px;
}
pre,
textarea {
  margin: 0;
  font:
    13px/1.6 'Cascadia Mono',
    Consolas,
    monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  tab-size: 4;
  padding: 10px 12px;
}
pre {
  min-height: 66px;
  max-height: 24vh;
}
textarea {
  flex: 1;
  min-height: 145px;
  border-radius: var(--radius-option);
  border: 1px solid var(--edge);
  background: var(--code);
  color: var(--text);
}
textarea:focus {
  border-color: var(--accent);
}
.footer {
  border-bottom: 0;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 12px;
  min-height: 53px;
}
.footer button {
  gap: 6px;
}
.modal p {
  overflow-wrap: anywhere;
  line-height: 1.6;
  margin-bottom: 14px;
}
@container (max-width:460px) {
  .body {
    padding: 0 8px 8px;
  }
  .row {
    gap: 4px;
  }
  .block-tools,
  .result-head {
    font-size: 12px;
  }
  .plain,
  .secondary {
    padding: 5px;
  }
  .version-head {
    padding: 5px;
    flex-wrap: wrap;
  }
  pre,
  textarea {
    padding: 8px;
    font-size: 12px;
  }
  .whole {
    flex-wrap: wrap;
  }
}
</style>
