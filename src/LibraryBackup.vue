<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { call } from 'mygo-runtime'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Copy,
  FileArchive,
  FolderClosed,
  Library,
  LoaderCircle,
  Sparkles,
  UsersRound,
} from 'lucide-vue-next'
import InfoHint from './InfoHint.vue'
import WorkspaceDirectory from './WorkspaceDirectory.vue'
import { message } from './board'
import { copy } from './messageActions'
import { collection, nativeStore, writeStore } from './store'
import type { Resource } from './resources'

type Preview = {
  token: string
  file: string
  items: { name: string; kind: string; local?: string }[]
  detached?: string[]
}
type Backup = { path: string; detached?: string[] }

defineProps<{ unsaved: boolean; updating: boolean }>()
const busy = defineModel<boolean>('busy', { required: true })
const moving = ref(false)
const stage = ref('')
const preview = ref<Preview>()
const error = ref('')
const result = ref('')
const path = ref('')
const detached = ref<string[]>([])
const counts = computed(() => {
  const items = collection<Resource>('resources').filter((item) => !item.builtin && item.kind !== 'MCP')
  const skills = items.filter((r) => r.kind === 'Skill').length
  const folders = items.filter((r) => r.kind === '分组').length
  return [
    { label: '资源', icon: Library, count: items.length - skills - folders },
    { label: '资源分组', icon: FolderClosed, count: folders },
    { label: '角色', icon: UsersRound, count: collection('roles').length },
    { label: 'Skills', icon: Sparkles, count: skills },
  ]
})
const adding = computed(() => preview.value?.items.filter((item) => !item.local).length ?? 0)

async function run(label: string, action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  stage.value = label
  error.value = result.value = path.value = ''
  detached.value = []
  try {
    await action()
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
    stage.value = ''
  }
}
function backup() {
  return run('正在备份…', async () => {
    const saved = await call<Backup | null>('Board.ExportLibrary')
    if (!saved) return
    path.value = saved.path
    detached.value = saved.detached ?? []
    result.value = '备份已保存'
  })
}
function choose() {
  return run('正在检查备份…', async () => {
    const selected = await call<Preview | null>('Board.PreviewLibraryImport')
    if (!selected) return
    preview.value = selected
    detached.value = selected.detached ?? []
  })
}
function merge() {
  const plan = preview.value
  if (!plan || !adding.value) return
  return run('正在合并…', async () => {
    const total = adding.value
    preview.value = undefined
    await writeStore('MergeLibrary', plan.token)
    result.value = '已新增 ' + total + ' 项，保留本机 ' + (plan.items.length - total) + ' 项'
    detached.value = plan.detached ?? []
  })
}
function release() {
  const token = preview.value?.token
  preview.value = undefined
  detached.value = []
  if (token) void call('Board.ReleaseLibraryImport', token).catch(() => {})
}
onBeforeUnmount(release)
</script>

<template>
  <section class="library-backup" :aria-busy="!!stage">
    <h4 class="hint-title">
      {{ preview ? '导入预览' : moving ? '更改工作目录' : '备份与迁移' }}
      <InfoHint
        v-if="preview"
        label="合并规则"
        text="按 ID 合并。相同 ID 的条目使用本机版本，同名但 ID 不同的条目都会保留。导入立即生效。"
      />
      <InfoHint
        v-else-if="!moving"
        label="备份范围"
        text="将已保存的资源、分组、角色和 Skills 打包为 ZIP，包含关联关系、脚本和素材。排除内置技能、MCP 连接、会话、任务与个人设置。"
      />
    </h4>
    <WorkspaceDirectory
      v-if="!preview && nativeStore()"
      v-model:busy="busy"
      v-model:moving="moving"
      :unsaved="unsaved"
      :updating="updating"
    />
    <template v-if="preview">
      <div class="row archive-name"><FileArchive :size="17" />{{ preview.file }}</div>
      <div class="row totals">
        <strong>新增 {{ adding }} 项</strong>
        <span>保留本机 {{ preview.items.length - adding }} 项</span>
      </div>
      <ul class="records scroll" aria-label="合并明细" tabindex="0">
        <li v-for="(item, i) in preview.items" :key="i">
          <span class="kind">{{ item.kind }}</span>
          <span
            >{{ item.name
            }}<template v-if="item.local && item.name !== item.local"> → {{ item.local }}</template></span
          >
          <span :class="{ added: !item.local }">{{ item.local ? '保留本机' : '新增' }}</span>
        </li>
      </ul>
      <p v-if="!adding" role="status">所有条目已在本机，无需导入。</p>
      <p v-else class="note">请仅导入可信备份，技能包可能包含脚本。导入时不会执行脚本。</p>
    </template>
    <template v-else-if="!moving">
      <div class="box">
        <h5>本机资料</h5>
        <div v-for="item in counts" :key="item.label" class="row stat">
          <component :is="item.icon" :size="16" />{{ item.label }}
          <strong class="ml">{{ item.count }}</strong>
        </div>
      </div>
      <p v-if="!nativeStore()" role="status">请先连接本机工作区数据库。</p>
      <p v-else class="note">备份文件未加密，分享前请检查资料和脚本中的敏感信息。</p>
    </template>
    <details v-if="!moving && detached.length" class="detached">
      <summary>有 {{ detached.length }} 处 MCP 关联需在目标电脑重新配置</summary>
      <p v-for="(name, i) in detached" :key="i">{{ name }}</p>
    </details>
    <div v-if="stage" class="row" role="status"><LoaderCircle class="spin" :size="16" />{{ stage }}</div>
    <div v-else-if="preview" class="row actions">
      <button class="secondary" @click="release">{{ adding ? '取消导入' : '返回' }}</button>
      <button v-if="adding" class="primary" @click="merge">确认合并</button>
    </div>
    <div v-else-if="!moving" class="row actions">
      <button
        class="primary"
        :disabled="!nativeStore() || !counts.some((item) => item.count)"
        @click="backup"
      >
        <ArrowUpFromLine :size="15" />导出备份
      </button>
      <button class="secondary" :disabled="!nativeStore()" @click="choose">
        <ArrowDownToLine :size="15" />导入备份
      </button>
    </div>
    <p v-if="!moving && error" role="alert" class="red">{{ error }}</p>
    <div v-if="!moving && result" role="status" class="result">
      <div class="row"><CheckCircle2 :size="16" />{{ result }}</div>
      <div v-if="path" class="row saved-path">
        <span>{{ path }}</span>
        <button class="icon" title="复制备份路径" aria-label="复制备份路径" @click="copy(path, '备份路径')">
          <Copy :size="15" />
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.library-backup {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 14px;
  font-size: var(--type-label);
  overflow-wrap: anywhere;
}
h4 {
  font-size: var(--type-section);
  margin: 0 26px 0 0;
  line-height: 1.35;
}
h5 {
  font-size: var(--type-ui);
  margin: 0 0 5px;
}
.box,
.records {
  margin: 0;
  padding: 13px 16px;
  border: 1px solid var(--edge);
  border-radius: var(--radius-panel);
  background: var(--field), var(--side);
}
.stat {
  gap: 10px;
  color: var(--normal);
  min-height: 37px;
}
.stat svg,
.archive-name svg,
.totals strong {
  color: var(--accent);
}
.stat strong {
  font-size: var(--type-item);
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.stat + .stat,
li + li {
  border-top: 1px solid var(--border);
}
.note,
.saved-path,
.kind,
.totals,
li span:last-child {
  color: var(--muted);
}
p,
.archive-name,
.saved-path,
details {
  line-height: 1.6;
}
.totals,
.actions {
  flex-wrap: wrap;
}
.totals {
  gap: 6px 16px;
}
.records {
  list-style: none;
  max-height: min(194px, 32vh);
  padding: 2px 12px;
  scrollbar-width: thin;
}
.records:focus-visible,
summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
li {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(42px, 16%) minmax(0, 1fr) auto;
  gap: 10px;
  padding: 9px 0;
}
li span:last-child {
  font-size: var(--type-caption);
}
.result,
.records .added {
  color: var(--green);
}
.saved-path {
  margin-top: 4px;
  user-select: text;
}
.detached {
  color: var(--amber);
}
summary {
  cursor: pointer;
}
</style>
