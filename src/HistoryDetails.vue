<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { callWith } from 'mygo-runtime'
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Copy,
  FileDiff,
  Folder,
  LoaderCircle,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-vue-next'
import { message } from './board'
import { changeNames, type GitFile, type GitPatch } from './git'
import { shortID, type HistoryChanges, type HistoryPair, type Revision } from './repoHistory'
import { calendarDay, clockTime } from './timeZone'
import PatchView from './PatchView.vue'
import ChoiceMenu from './ChoiceMenu.vue'

const props = defineProps<{
  root: string
  svn: boolean
  revision: Revision
  pair: HistoryPair
  expanded: boolean
}>()
const emit = defineEmits<{ swap: []; clear: []; expand: []; copy: [] }>()
const details = ref(false)
const parent = ref('')
const changes = shallowRef<HistoryChanges>()
const selected = shallowRef<GitFile>()
const patch = shallowRef<GitPatch>()
const error = ref('')
const patchError = ref('')
const retry = ref(0)
const id = (value: string) => shortID(value, props.svn)
const provider = props.svn ? 'svn' : 'git'
const single = computed(() => !props.pair.from)
const pair = computed(() =>
  single.value && parent.value ? { from: parent.value, to: props.pair.to } : props.pair,
)
const versions = computed(() => ({
  from: changes.value?.base ? id(changes.value.base) : '空目录',
  to: id(pair.value.to),
}))
watch(
  [() => pair.value.from, () => pair.value.to, retry],
  async ([from, to], _, cleanup) => {
    const job = new AbortController()
    cleanup(() => job.abort())
    error.value = ''
    changes.value = selected.value = undefined
    try {
      const result = await callWith<HistoryChanges>(
        'Board.HistoryFiles',
        [props.root, { provider, from, to }],
        {
          signal: job.signal,
        },
      )
      if (job.signal.aborted) return
      changes.value = result
      selected.value = result.files[0]
    } catch (e) {
      if (!job.signal.aborted) error.value = message(e)
    }
  },
  { immediate: true },
)
watch(selected, async (file, _, cleanup) => {
  patch.value = undefined
  patchError.value = file?.blocked || ''
  if (!file || file.blocked) return
  const job = new AbortController()
  cleanup(() => job.abort())
  try {
    const value = await callWith<GitPatch>(
      'Board.HistoryPatch',
      [props.root, { provider, from: changes.value!.base, to: pair.value.to }, file.path, file.from || ''],
      { signal: job.signal },
    )
    if (!job.signal.aborted) patch.value = value
  } catch (e) {
    if (!job.signal.aborted) patchError.value = message(e)
  }
})
</script>

<template>
  <section class="history-detail" aria-label="提交详情">
    <header class="row detail-tools">
      <button
        v-if="single"
        class="plain subject"
        :aria-expanded="details"
        :title="details ? '收起提交详情' : '展开提交详情'"
        @click="details = !details"
      >
        <ChevronDown v-if="details" :size="15" /><ChevronRight v-else :size="15" />
        <code class="accent">{{ id(revision.id) }}</code>
        <span class="truncate">{{ revision.message.split('\n')[0] || '无提交说明' }}</span>
      </button>
      <template v-else>
        <strong>对比</strong>
        <code class="accent">{{ id(pair.from) }} → {{ id(pair.to) }}</code>
        <button v-if="pair.to !== 'WORKTREE'" class="icon" title="交换对比方向" @click="emit('swap')">
          <ArrowLeftRight />
        </button>
        <button class="icon" title="退出对比" @click="emit('clear')"><X /></button>
      </template>
      <span class="ml" />
      <ChoiceMenu
        v-if="single && (revision.parents?.length || 0) > 1"
        kind="field"
        label="对比父提交"
        :value="parent || revision.parents![0]"
        :options="
          revision.parents!.map((value, i) => ({ value, label: '父提交 ' + (i + 1) + ' · ' + id(value) }))
        "
        @change="parent = $event"
      />
      <span v-if="changes" class="count">{{ changes.files.length }} 个文件</span>
      <button v-if="single" class="icon" :title="svn ? '复制版本号' : '复制提交 ID'" @click="emit('copy')">
        <Copy />
      </button>
      <button class="icon" :title="expanded ? '返回提交列表' : '展开变更详情'" @click="emit('expand')">
        <Minimize2 v-if="expanded" /><Maximize2 v-else />
      </button>
    </header>
    <div v-if="single && details" class="full-message scroll">
      <div>
        {{ revision.author || '未知作者' }} ·
        {{ revision.time ? calendarDay(revision.time) + ' ' + clockTime(revision.time) : '未知时间' }} ·
        {{ svn ? 'r' : '' }}{{ revision.id }}
      </div>
      <pre>{{ revision.message || '无提交说明' }}</pre>
    </div>
    <div v-if="error" class="detail-state">
      <span class="red">{{ error }}</span><button class="secondary" @click="retry++">重试</button>
    </div>
    <div v-else-if="!changes" class="detail-state"><LoaderCircle class="spin" :size="18" />正在读取变更…</div>
    <div v-else-if="!selected" class="detail-state"><FileDiff :size="18" />两个版本之间没有文件差异</div>
    <div v-else class="history-diff">
      <div class="history-files scroll item-list" aria-label="变更文件">
        <button
          v-for="file in changes.files"
          :key="file.path"
          :aria-current="file === selected"
          :title="(file.from ? file.from + ' → ' : '') + file.path + ' · ' + changeNames[file.kind]"
          @click="selected = file"
        >
          <span class="kind" :class="file.kind">{{ file.kind }}</span>
          <Folder v-if="file.svn?.dir" :size="14" />
          <span dir="rtl" class="truncate"
            ><bdi>{{ file.path }}</bdi></span
          >
        </button>
      </div>
      <PatchView
        :key="selected.path"
        :file="selected"
        :patch="patch"
        :error="patchError"
        :source="versions.from"
        :dest="versions.to"
      />
    </div>
  </section>
</template>

<style scoped>
.history-detail {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  background: var(--surface);
  container-type: inline-size;
}
.detail-tools {
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border);
  font-size: 13px;
}
.subject {
  flex: 1;
  min-width: 0;
  justify-content: flex-start;
  color: var(--text);
  font-weight: 550;
}
.subject code,
.count {
  flex: none;
}
.count {
  color: var(--muted);
  font-size: 12px;
}
.detail-tools :deep(.choice-trigger.field) {
  width: auto;
  padding: 4px 9px;
  font-size: 12px;
  max-width: 190px;
}
.full-message {
  padding: 10px 18px;
  max-height: 35%;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--border);
}
.full-message pre {
  white-space: pre-wrap;
  margin: 5px 0 0;
  color: var(--text);
  font: inherit;
  user-select: text;
}
.history-diff {
  display: grid;
  grid-template-columns: clamp(185px, 25%, 320px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
}
.history-files {
  padding: 7px;
  border-right: 1px solid var(--border);
  background: var(--side);
}
.history-files button {
  padding: 7px 9px;
  font-size: 13px;
  justify-content: flex-start;
  text-align: left;
  min-width: 0;
  border-radius: var(--radius-item);
  color: var(--normal);
}
.history-files button[aria-current='true'] {
  background: var(--selected);
  color: var(--accent);
}
.kind {
  font-family: monospace;
  font-weight: 600;
  color: var(--blue);
}
.kind.A {
  color: var(--green);
}
.kind.D {
  color: var(--red);
}
.kind.R {
  color: var(--amber);
}
.detail-state {
  display: flex;
  flex: 1;
  gap: 10px;
  align-items: center;
  justify-content: center;
  overflow: auto;
  color: var(--muted);
  padding: 16px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
@container (max-width:650px) {
  .history-diff {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }
  .history-files {
    display: flex;
    align-items: center;
    max-height: 50px;
    border-right: none;
    border-bottom: 1px solid var(--border);
  }
  .history-files button {
    flex: none;
    max-width: min(215px, 80%);
    padding: 5px 8px;
  }
  .detail-tools {
    padding: 5px 8px;
  }
  .count {
    display: none;
  }
}
@container (max-width:460px) {
  .detail-tools:has(.choice-trigger) .subject {
    flex-basis: 100%;
  }
}
</style>
