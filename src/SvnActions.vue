<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { call, callWith } from 'mygo-runtime'
import {
  AlertTriangle,
  ArrowDownToLine,
  Check,
  FileMinus2,
  GitCommitHorizontal,
  LoaderCircle,
  Undo2,
} from 'lucide-vue-next'
import { message, toast } from './board'
import { useContextMenu } from './contextMenu'
import { changeNames, type GitFile, type GitStatus } from './git'

const props = defineProps<{
  repo: GitStatus
  draft: string
  checked: GitFile[]
  hiddenCount: number
  busy: boolean
}>()
const emit = defineEmits<{
  start: []
  finish: [problem: string, committed: boolean]
  conflicts: []
}>()
const labels = { commit: '提交', update: '更新', revert: '撤销更改', ignore: '忽略', add: '添加目录' }
type Action = keyof typeof labels
const action = ref<Action>('commit')
const running = ref<Action>()
const dialog = ref<HTMLDialogElement>()
const targets = ref<GitFile[]>([])
const stamp = ref('')
const problem = ref('')
const { menu, keys, position } = useContextMenu()
const conflicts = computed(() => props.repo.files.some((f) => f.kind === 'U'))
const canCommit = computed(() => !!props.checked.length && !!props.draft.trim())
const needsStamp = computed(() => action.value === 'commit' || action.value === 'revert')
const tip = computed(() =>
  conflicts.value
    ? '查看待解决的冲突'
    : !props.checked.length
      ? '请勾选要提交的变更'
      : !props.draft.trim()
        ? '请填写提交说明'
        : '提交勾选的变更到 SVN 服务器 · Ctrl+Enter',
)
let job: AbortController | undefined
function context(event: MouseEvent | KeyboardEvent, path: string) {
  const file = props.repo.files.find((f) => f.path === path)
  if (props.busy || file?.kind !== '?' || file.blocked) return
  targets.value = [file]
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  if ('clientX' in event && (event.clientX || event.clientY)) position(event.clientX, event.clientY)
  else position(box.left + 12, box.bottom)
}
async function ask(next: Action, files: GitFile[] = []) {
  if (props.busy) return
  menu.value?.hidePopover()
  job?.abort()
  action.value = next
  targets.value = files
  stamp.value = problem.value = ''
  dialog.value?.showModal()
  if (!needsStamp.value) return
  const task = (job = new AbortController())
  try {
    const value = await callWith<string>(
      'Board.SvnStamp',
      [props.repo.root, props.repo.version, files.map((f) => f.path), next === 'revert'],
      { signal: task.signal },
    )
    if (!task.signal.aborted) stamp.value = value
  } catch (e) {
    if (!task.signal.aborted) problem.value = message(e)
  }
}
function activate() {
  if (props.busy) return
  if (conflicts.value) return emit('conflicts')
  if (!canCommit.value) return toast(tip.value)
  void ask('commit', props.checked)
}
async function run() {
  if (props.busy || problem.value || (needsStamp.value && !stamp.value)) return
  const { root, version } = props.repo
  const paths = targets.value.map((f) => f.path)
  const task = action.value
  running.value = task
  dialog.value?.close()
  emit('start')
  let error = ''
  try {
    switch (task) {
      case 'commit':
        await call('Board.SvnCommit', root, version, paths, stamp.value, props.draft)
        toast('已提交到 SVN 服务器 · ' + paths.length + ' 项')
        break
      case 'update': {
        const n = await call<number>('Board.SvnUpdate', root, version)
        toast(n ? '已更新，有 ' + n + ' 项冲突待处理' : '已更新 SVN 工作副本')
        break
      }
      case 'revert':
        await call('Board.SvnDiscard', root, version, paths, stamp.value)
        toast('已撤销 ' + paths.length + ' 项更改')
        break
      case 'ignore':
        await call('Board.SvnIgnore', root, version, paths[0])
        toast('已加入上级目录的 svn:ignore，请勾选目录属性提交规则')
        break
      case 'add':
        await call('Board.SvnAddDirectory', root, version, paths[0])
        toast('已添加目录，请勾选需要提交的文件')
    }
  } catch (e) {
    error = message(e)
  } finally {
    running.value = undefined
    emit('finish', error, !error && task === 'commit')
  }
}
watch(
  () => props.repo.version,
  () => {
    menu.value?.hidePopover()
    dialog.value?.close()
  },
)
onUnmounted(() => job?.abort())
defineExpose({ activate, context, ask })
</script>

<template>
  <div class="row svn-actions">
    <button
      class="primary commit"
      :disabled="busy || (!conflicts && !canCommit)"
      :title="tip"
      @click="activate"
    >
      <LoaderCircle v-if="running === 'commit'" class="spin" :size="15" />
      <AlertTriangle v-else-if="conflicts" :size="15" />
      <Check v-else :size="16" />
      {{
        conflicts
          ? '查看冲突'
          : running === 'commit'
            ? '提交中'
            : '提交' + (checked.length ? ' · ' + checked.length : '')
      }}
    </button>
    <button
      class="secondary"
      :disabled="busy || conflicts"
      title="从 SVN 服务器更新工作副本"
      @click="ask('update')"
    >
      <LoaderCircle v-if="running === 'update'" class="spin" :size="15" />
      <ArrowDownToLine v-else :size="15" />更新
    </button>
  </div>
  <div
    ref="menu"
    popover="auto"
    role="menu"
    aria-label="SVN 变更操作"
    class="context-menu menu-list scroll"
    @keydown.stop="keys"
  >
    <button role="menuitem" :disabled="busy" @click="ask('ignore', targets)">
      <FileMinus2 />添加到 svn:ignore
    </button>
  </div>
  <dialog ref="dialog" aria-label="确认 SVN 操作" @click.self="dialog?.close()" @close="job?.abort()">
    <div class="modal scroll">
      <div class="row modal-title">
        <Undo2 v-if="action === 'revert'" :size="19" class="red" />
        <GitCommitHorizontal v-else :size="19" />
        <h3>{{ labels[action] }} · {{ repo.branch }}</h3>
      </div>
      <p class="truncate" :title="repo.root">{{ repo.root }}</p>
      <template v-if="action === 'commit'">
        <p>
          以下 {{ targets.length }} 项将直接提交到 SVN 服务器。<strong v-if="hiddenCount"
            >其中 {{ hiddenCount }} 项被当前筛选隐藏。</strong
          >
        </p>
        <pre class="scroll">{{ draft.trim() }}</pre>
      </template>
      <p v-else-if="action === 'update'">
        从服务器更新整个工作副本，并合并本地更改。发生冲突时会保留现场，供你处理。外部工作副本保持不变。
      </p>
      <p v-else-if="action === 'ignore'">
        将此名称加入上级目录的 svn:ignore 属性，保留本地内容。提交目录属性后规则才会同步到服务器。
      </p>
      <p v-else-if="action === 'add'">只将目录本身加入版本控制。下一步可单独勾选其中的文件。</p>
      <p v-else>
        将所列项目恢复到 SVN 基准版本。新增文件会取消添加并保留在本地。<strong class="red"
          >未提交的修改和属性更改会丢失，无法撤回。</strong
        >
      </p>
      <ul v-if="targets.length" class="scroll">
        <li v-for="f in targets" :key="f.path">
          {{ action === 'commit' && f.kind === '?' ? '新增' : changeNames[f.kind] }} ·
          {{ f.path === '.' ? '根目录' : f.path }}{{ f.svn?.props && f.kind !== 'P' ? '（含属性更改）' : '' }}
        </li>
      </ul>
      <p v-if="problem" role="alert" class="red">{{ problem }}</p>
      <div class="row dialog-actions">
        <button class="secondary ml" autofocus @click="dialog?.close()">取消</button>
        <button
          :class="action === 'revert' ? 'secondary red' : 'primary'"
          :disabled="busy || !!problem || (needsStamp && !stamp)"
          @click="run"
        >
          {{ needsStamp && !stamp && !problem ? '正在核对文件…' : '确认' + labels[action] }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.svn-actions {
  gap: 8px;
  flex-wrap: wrap;
}
.svn-actions button {
  min-height: 34px;
  padding: 7px 12px;
  gap: 6px;
}
.commit {
  flex: 1;
}
.modal {
  max-height: 88vh;
  font-size: 13px;
  color: var(--normal);
  overflow-wrap: anywhere;
}
.modal p,
.modal pre,
.modal ul {
  margin: 0 0 12px;
  line-height: 1.65;
}
.modal pre {
  white-space: pre-wrap;
  background: var(--side);
  color: var(--text);
  font: inherit;
  padding: 10px;
  border-radius: var(--radius-option);
  max-height: 17vh;
}
.modal ul {
  padding-left: 20px;
  max-height: 25vh;
}
.modal strong {
  display: block;
}
.dialog-actions {
  gap: 8px;
}
</style>
