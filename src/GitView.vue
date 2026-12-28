<script lang="ts">
const drafts = new Map<string, string>()
const providerChoices = new Map<string, string>()
let lastRoot = ''
// A single read-only preview avoids a blank loading page on a quick return.
// Always revalidate locally before enabling writes or requesting a patch.
let preview: { path: string; repo: GitStatus; revision: number } | undefined
</script>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { call, callWith } from 'mygo-runtime'
import {
  CheckCheck,
  Copy,
  Database,
  FolderPlus,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  LoaderCircle,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Undo2,
  X,
} from 'lucide-vue-next'
import {
  chooseFolder,
  filterPage,
  message,
  nameOf,
  normalize,
  predictionDefaults,
  projectFilter,
  projects,
  same,
  selectedGroup,
  sessionDefaults,
  toast,
} from './board'
import { savedSettings } from './defaults'
import ChoiceMenu from './ChoiceMenu.vue'
import { projectOptions } from './projectOptions'
import GitDiff from './GitDiff.vue'
import RepoHistory from './RepoHistory.vue'
import GitChanges from './GitChanges.vue'
import GitIgnore from './GitIgnore.vue'
import GitActions from './GitActions.vue'
import SvnActions from './SvnActions.vue'
import GitConflict from './GitConflict.vue'
import {
  branchRevision,
  fileKey,
  svnSelectable,
  type GitFile,
  type IgnoreChange,
  type GitStatus,
  type RepositoryRoots,
  type GitAction,
  type SyncResult,
  type Resolution,
} from './git'

const paths = computed(() => selectedGroup.value?.paths ?? projects.value)
const cwd = computed(
  () => projectFilter.value || paths.value.find((p) => same(lastRoot, p)) || paths.value[0] || '',
)
async function selectProject(path?: string) {
  const next = path ?? (await chooseFolder())
  if (next && !same(next, cwd.value)) filterPage({ project: next })
}

const repo = shallowRef<GitStatus>()
const roots = shallowRef<RepositoryRoots>()
const requested = ref('')
const providers = computed(() =>
  roots.value?.git && roots.value.svn
    ? [
        { value: 'git', label: 'Git', icon: GitBranch, hint: roots.value.git },
        { value: 'svn', label: 'SVN', icon: Database, hint: roots.value.svn },
      ]
    : [],
)
const currentProvider = computed(() =>
  repo.value ? (repo.value.svn ? 'svn' : 'git') : requested.value || (roots.value?.preferSvn ? 'svn' : 'git'),
)
const historyMode = ref(false)
const history = ref<InstanceType<typeof RepoHistory>>()
const selected = ref('')
const search = ref('')
const failure = ref('')
const loading = ref(false)
const restoring = ref(false)
const writing = ref(false)
const generating = ref(false)
const draft = ref('')
const generatedNote = ref('')
const replacedDraft = ref('')
const confirm = ref<HTMLDialogElement>()
const ignoreMenu = ref<InstanceType<typeof GitIgnore>>()
const actions = ref<InstanceType<typeof GitActions>>()
const svnActions = ref<InstanceType<typeof SvnActions>>()
const checked = ref(new Set<string>())
const svnFiles = computed(() => repo.value?.files.filter((f) => checked.value.has(f.path)) ?? [])
const running = ref<GitAction>()
const problem = ref('')
const edits = new Map<string, string>()
type BatchAction = 'stageAll' | 'unstageAll'
type Discard = { files: GitFile[]; stamp: string }
const confirming = ref<BatchAction | Discard>('stageAll')
const discard = computed(() => (typeof confirming.value === 'string' ? undefined : confirming.value))
let discardJob: AbortController | undefined
const selectedFile = computed(() => repo.value?.files.find((f) => fileKey(f) === selected.value))
const staged = computed(() => repo.value?.files.filter((f) => f.staged) || [])
const conflicts = computed(() => repo.value?.files.filter((f) => f.kind === 'U') || [])
const unstaged = computed(() => repo.value?.files.filter((f) => !f.staged && f.kind !== 'U') || [])
const stageable = computed(() => unstaged.value.filter((f) => !f.blocked))
const confirmFiles = computed(
  () => discard.value?.files ?? (confirming.value === 'stageAll' ? stageable.value : staged.value),
)
const hiddenCount = computed(() => confirmFiles.value.filter((f) => !matches(f)).length)
const confirmLabel = computed(() => (confirming.value === 'stageAll' ? '全部暂存' : '全部取消暂存'))
const merging = computed(() => repo.value?.operation === 'MERGE_HEAD')
const busy = computed(() => loading.value || writing.value || generating.value)
const hint = computed(() => {
  if (restoring.value) return '正在核对本地变更…'
  if (repo.value?.svn) {
    if (conflicts.value.length) return '请先处理 ' + conflicts.value.length + ' 项冲突'
    if (generatedNote.value) return generatedNote.value
    if (!repo.value.files.length) return '工作副本没有本地更改'
    return svnFiles.value.length
      ? '已勾选 ' + svnFiles.value.length + ' 项，提交到 SVN 服务器'
      : '勾选要提交的变更'
  }
  if (conflicts.value.length) return '选择冲突文件，处理后逐个暂存'
  if (merging.value) return '冲突已解决，可完成合并'
  if (repo.value?.operation) return '请在外部 Git 中完成当前操作'
  if (generatedNote.value) return generatedNote.value
  if (staged.value.length) return repo.value?.upstream ? '提交已暂存内容，自动合并更新' : '仅提交已暂存的更改'
  if (!repo.value?.files.length && repo.value?.upstream) return '跟踪 ' + repo.value.upstream
  return repo.value?.files.length ? '点文件旁的 + 暂存更改' : '没有可暂存的更改'
})
const scope = computed(() => (repo.value?.svn ? '勾选的' : staged.value.length ? '已暂存' : '全部'))
function matches(file: GitFile) {
  return file.path.toLowerCase().includes(search.value.trim().toLowerCase())
}
const groups = computed(() => [
  conflicts.value.filter(matches),
  staged.value.filter(matches),
  unstaged.value.filter(matches),
])
const draftKey = computed(() =>
  repo.value
    ? normalize(repo.value.root) +
      '\n' +
      (repo.value.svn ? 'svn:working' : repo.value.branch) +
      (merging.value ? '\nmerge' : '')
    : '',
)
function checkFiles(files: GitFile[], value: boolean) {
  if (busy.value || !repo.value?.svn) return
  const dirs = new Set(
    repo.value.files.filter((f) => f.svn?.dir && f.kind === 'A' && !f.blocked).map((f) => f.path),
  )
  for (const f of files) {
    if (value) {
      checked.value.add(f.path)
      for (let i = f.path.indexOf('/'); i !== -1; i = f.path.indexOf('/', i + 1)) {
        const parent = f.path.slice(0, i)
        if (dirs.has(parent)) checked.value.add(parent)
      }
    } else {
      checked.value.delete(f.path)
      if (dirs.has(f.path))
        for (const p of checked.value) if (p.startsWith(f.path + '/')) checked.value.delete(p)
    }
  }
  if (generatedNote.value) generatedNote.value = '勾选范围已变化，请核对提交说明'
}
function startSvn() {
  writing.value = true
  problem.value = ''
}
function finishSvn(error: string, committed: boolean) {
  writing.value = false
  problem.value = error
  if (committed) {
    draft.value = replacedDraft.value = generatedNote.value = ''
    checked.value.clear()
  }
  void refresh()
}
watch(
  draft,
  (v) => {
    if (!draftKey.value) return
    if (v) drafts.set(draftKey.value, v)
    else drafts.delete(draftKey.value)
  },
  { flush: 'sync' },
)

let statusJob: AbortController | undefined
let draftJob: AbortController | undefined
let epoch = 0
async function refresh(prefer?: string): Promise<void> {
  if (!cwd.value || generating.value || writing.value || document.querySelector('.git-view dialog[open]'))
    return
  statusJob?.abort()
  const job = (statusJob = new AbortController())
  const path = cwd.value
  loading.value = true
  failure.value = ''
  try {
    const next = requested.value
      ? await callWith<GitStatus>('Board.RepositoryStatus', [path, requested.value], { signal: job.signal })
      : await callWith<GitStatus>('Board.GitStatus', [path], { signal: job.signal })
    if (job.signal.aborted) return
    roots.value = next.roots
    const old = draftKey.value
    const changed = repo.value?.version !== next.version
    const newConflict = !conflicts.value.length && next.files.some((f) => f.kind === 'U')
    repo.value = next
    if (next.svn) {
      const retained = next.files.filter((f) => checked.value.has(f.path) && svnSelectable(f))
      checked.value = new Set(retained.map((f) => f.path))
    } else checked.value.clear()
    if (old !== draftKey.value) {
      edits.clear()
      problem.value = ''
      draft.value = drafts.get(draftKey.value) || ''
      generatedNote.value = ''
      replacedDraft.value = ''
    } else if (changed && generatedNote.value) {
      generatedNote.value = '变更已更新，请核对提交说明'
    }
    if (newConflict) search.value = ''
    const file =
      (newConflict && conflicts.value[0]) ||
      next.files.find((f) => fileKey(f) === (prefer ?? selected.value)) ||
      conflicts.value[0] ||
      staged.value[0] ||
      unstaged.value[0]
    selected.value = file ? fileKey(file) : ''
  } catch (e) {
    if (!job.signal.aborted) {
      const detected = await call<RepositoryRoots>('Board.RepositoryRoots', path).catch(() => undefined)
      if (job.signal.aborted) return
      roots.value = detected
      if (!providers.value.length && requested.value) {
        requested.value = ''
        providerChoices.delete(normalize(path))
        return refresh()
      }
      repo.value = undefined
      failure.value = message(e)
    }
  } finally {
    if (!job.signal.aborted) loading.value = restoring.value = false
  }
}
function reset() {
  epoch++
  statusJob?.abort()
  draftJob?.abort()
  discardJob?.abort()
  confirm.value?.close()
  running.value = undefined
  problem.value = ''
  edits.clear()
  checked.value.clear()
  loading.value = restoring.value = writing.value = generating.value = false
}
function loadProject(path: string, switching = false) {
  reset()
  repo.value = undefined
  if (!switching) roots.value = undefined
  requested.value = providerChoices.get(normalize(path)) || ''
  selected.value = search.value = failure.value = draft.value = generatedNote.value = replacedDraft.value = ''
  if (!path) return
  if (!switching && preview && same(path, preview.path) && preview.revision === branchRevision.value) {
    restoring.value = true
    repo.value = preview.repo
    roots.value = preview.repo.roots
    draft.value = drafts.get(draftKey.value) || ''
  }
  preview = undefined
  lastRoot = path
  void refresh()
}
function switchProvider(value: string) {
  if (busy.value || value === currentProvider.value || !providers.value.some((p) => p.value === value)) return
  providerChoices.set(normalize(cwd.value), value)
  loadProject(cwd.value, true)
}
watch(cwd, (path) => loadProject(path), { immediate: true })
async function reload() {
  if (busy.value) return
  if (historyMode.value && history.value) {
    history.value.reload()
    return
  }
  const token = epoch
  await refresh()
  if (token === epoch) void actions.value?.checkRemote(true)
}
function onFocus() {
  if (!busy.value) void refresh()
}
watch(branchRevision, () => void refresh())
onMounted(() => window.addEventListener('focus', onFocus))
onUnmounted(() => {
  if (repo.value && !writing.value && !repo.value.operation && (!loading.value || restoring.value))
    preview = { path: lastRoot, repo: repo.value, revision: branchRevision.value }
  reset()
  window.removeEventListener('focus', onFocus)
})

function showConflicts() {
  search.value = ''
  if (conflicts.value.length) selected.value = fileKey(conflicts.value[0])
}
async function write(action: GitFile | BatchAction | GitAction | Resolution | Discard | IgnoreChange) {
  const s = repo.value
  if (
    !s ||
    busy.value ||
    (action === 'stageAll' && !stageable.value.length) ||
    (action === 'unstageAll' && !staged.value.length)
  )
    return
  const token = epoch
  const key = draftKey.value
  writing.value = true
  problem.value = ''
  let prefer = selected.value
  try {
    if (action === 'stageAll' || action === 'unstageAll') {
      const stage = action === 'stageAll'
      const count = stage ? stageable.value.length : staged.value.length
      const selected = selectedFile.value
      if (selected && !selected.blocked) prefer = fileKey({ ...selected, staged: stage })
      await call(stage ? 'Board.GitStageAll' : 'Board.GitUnstageAll', s.root, s.version)
      if (token === epoch) {
        const skipped = stage ? unstaged.value.length - count : 0
        toast(
          (stage ? '已暂存 ' : '已取消暂存 ') +
            count +
            ' 个文件' +
            (skipped ? '，跳过 ' + skipped + ' 个冲突文件或嵌套仓库' : ''),
        )
      }
    } else if (typeof action === 'string') {
      running.value = action
      const notices: string[] = []
      let committed = false
      if (action === 'commit') {
        const hash = await call<string>('Board.GitCommit', s.root, s.version, draft.value)
        notices.push('已提交到 ' + s.branch + ' · ' + hash)
        committed = true
      } else if (action === 'finish' || action === 'abort') {
        await call('Board.GitMerge', s.root, s.version, action, draft.value)
        committed = action === 'finish'
        notices.push(committed ? '已完成本地合并提交' : '已中止合并')
        if (token === epoch) edits.clear()
      } else {
        const result = await call<SyncResult>('Board.GitSync', s.root, s.version, action, draft.value)
        if (result.commit) {
          committed = true
          notices.push('已本地提交 ' + result.commit)
        }
        if (result.merged) notices.push('已合并远程更新')
        if (result.pushed) notices.push('已推送到 ' + s.upstream)
        if (result.conflict) notices.push('合并暂停，请处理冲突')
        if (result.problem) {
          notices.push(result.problem)
          if (token === epoch) problem.value = notices.join(' · ')
        }
      }
      if (committed || action === 'abort') {
        drafts.delete(key)
        if (token === epoch) draft.value = replacedDraft.value = generatedNote.value = ''
      }
      toast(notices.join(' · ') || '已是最新状态')
    } else if ('ignore' in action) {
      const changed = await call<boolean>('Board.GitIgnore', s.root, s.version, action.ignore, action.dir)
      if (token === epoch) toast((changed ? '已添加到 ' : '规则已存在于 ') + action.dir + '.gitignore')
    } else if ('files' in action) {
      const paths = action.files.map((file) => file.path)
      await call('Board.GitDiscard', s.root, s.version, paths, action.stamp)
      if (token === epoch) {
        const selected = action.files.find((file) => fileKey(file) === prefer)
        if (selected) prefer = fileKey({ ...selected, staged: true })
        toast('已撤销 ' + paths.length + ' 个文件的未暂存更改')
      }
    } else if ('choice' in action) {
      await call(
        s.svn ? 'Board.SvnResolve' : 'Board.GitResolve',
        s.root,
        s.version,
        action.path,
        action.stamp,
        action.choice,
        action.text,
      )
      if (token === epoch) {
        edits.delete(action.path + '\n' + action.stamp)
        const next = conflicts.value.find((f) => f.path !== action.path)
        prefer = next ? fileKey(next) : (s.svn ? 'work:' : 'index:') + action.path
        search.value = ''
        toast((s.svn ? '已标记为已解决 · ' : '已解决并暂存 · ') + action.path)
      }
    } else {
      await call('Board.GitStage', s.root, action.path, !action.staged, s.version)
      if (prefer === fileKey(action)) prefer = fileKey({ ...action, staged: !action.staged })
    }
  } catch (e) {
    if (token === epoch) problem.value = message(e)
    else toast(message(e))
  } finally {
    if (token === epoch) {
      writing.value = false
      running.value = undefined
      void refresh(prefer)
    }
  }
}
function askBatch(action: BatchAction) {
  confirming.value = action
  if (!hiddenCount.value) return void write(action)
  confirm.value?.showModal()
}
async function askDiscard(files: GitFile[]) {
  const s = repo.value
  if (!s || busy.value || s.operation || !files.length) return
  const job = (discardJob = new AbortController())
  confirming.value = { files, stamp: '' }
  confirm.value?.showModal()
  try {
    const stamp = await callWith<string>(
      'Board.GitDiscardStamp',
      [s.root, s.version, files.map((file) => file.path)],
      { signal: job.signal },
    )
    if (!job.signal.aborted && discard.value) discard.value.stamp = stamp
  } catch (e) {
    if (job.signal.aborted) return
    confirm.value?.close()
    problem.value = message(e)
    void refresh()
  }
}
function confirmWrite() {
  if (discard.value && !discard.value.stamp) return
  confirm.value?.close()
  void write(confirming.value)
}
async function generate() {
  const s = repo.value
  if (!s || busy.value || !s.files.length) return
  const job = (draftJob = new AbortController())
  generating.value = true
  try {
    const sample = !s.svn && savedSettings.gitMessageMode === 'sample'
    const data = await callWith<{ message: string; omitted: number }>(
      s.svn ? 'Board.SvnMessage' : sample ? 'Board.GitSampleMessage' : 'Board.GitMessage',
      s.svn
        ? [s.root, s.version, svnFiles.value.map((f) => f.path), sessionDefaults.value.model]
        : sample
          ? [s.root, s.version, predictionDefaults.value.model, predictionDefaults.value.effort]
          : [s.root, s.version, sessionDefaults.value.model],
      { signal: job.signal },
    )
    if (job.signal.aborted) return
    replacedDraft.value = draft.value
    draft.value = data.message
    generatedNote.value =
      '根据' + scope.value + '变更生成' + (data.omitted ? '，已略过 ' + data.omitted + ' 个文件的内容' : '')
  } catch (e) {
    if (!job.signal.aborted) toast(message(e))
  } finally {
    if (draftJob === job) generating.value = false
  }
}
function undoGeneration() {
  draft.value = replacedDraft.value
  replacedDraft.value = generatedNote.value = ''
}
async function copy() {
  try {
    await navigator.clipboard.writeText(draft.value)
    toast('已复制提交说明')
  } catch {
    toast('复制失败，请选中文字后按 Ctrl+C')
  }
}
</script>

<template>
  <section
    class="git-view"
    :aria-label="(currentProvider === 'svn' ? 'SVN' : 'Git') + (historyMode && repo ? ' 提交历史' : ' 变更')"
  >
    <div class="repo-bar row" :class="{ mixed: providers.length }">
      <ChoiceMenu
        kind="project"
        label="选择版本控制项目"
        :options="projectOptions"
        :value="cwd"
        :caption="cwd ? nameOf(cwd) : '选择项目'"
        @change="selectProject"
      />
      <ChoiceMenu
        v-if="providers.length"
        kind="field"
        label="版本控制系统"
        :options="providers"
        :value="currentProvider"
        :disabled="busy"
        @change="switchProvider"
      />
      <span
        v-if="repo"
        class="branch-name row"
        :title="repo.svn ? '工作副本根目录版本 · ' + repo.branch : repo.branch"
      >
        <template v-if="!providers.length">
          <Database v-if="repo.svn" :size="15" /><GitBranch v-else :size="15" />
        </template>
        <span class="truncate">{{ repo.svn && providers.length ? repo.branch.replace(/^SVN /, '') : repo.branch }}</span>
      </span>
      <span class="repo-path truncate" :title="repo?.root || cwd">{{ repo?.root || cwd }}</span>
      <div v-if="repo" class="segments repo-modes ml" role="group" aria-label="版本控制视图">
        <button :class="{ chosen: !historyMode }" :aria-pressed="!historyMode" @click="historyMode = false">
          工作区
        </button>
        <button
          :class="{ chosen: historyMode }"
          :aria-pressed="historyMode"
          :disabled="writing || generating"
          @click="historyMode = true"
        >
          提交历史
        </button>
      </div>
      <button class="icon" :class="{ ml: !repo }" title="选择本地文件夹" @click="selectProject()">
        <FolderPlus />
      </button>
      <button
        class="icon"
        :disabled="busy || !cwd || history?.loading"
        :title="historyMode && repo ? '刷新提交历史' : '刷新变更'"
        @click="reload()"
      >
        <RefreshCw :class="{ spin: (loading && !restoring) || history?.loading }" />
      </button>
    </div>
    <div v-if="!repo" class="empty">
      <LoaderCircle v-if="loading" class="spin" :size="28" />
      <GitBranch v-else :size="32" />
      <h3>{{ loading ? '正在读取仓库…' : failure || '选择项目查看 Git 或 SVN 变更' }}</h3>
      <button v-if="!loading" class="secondary" @click="selectProject()">
        <FolderPlus :size="16" />选择本地文件夹
      </button>
    </div>
    <RepoHistory v-else-if="historyMode" ref="history" :key="currentProvider + repo.root" :repo="repo" />
    <template v-else>
      <section class="git-changes" aria-label="源代码管理">
        <div class="message">
          <div class="row caption">
            <strong>{{ merging ? '合并说明' : '提交说明' }}</strong>
            <button
              v-if="replacedDraft && !busy"
              class="icon ml"
              title="恢复生成前的草稿"
              @click="undoGeneration"
            >
              <Undo2 />
            </button>
            <button
              v-if="draft"
              class="icon"
              :class="{ ml: !replacedDraft || busy }"
              title="复制提交说明"
              @click="copy"
            >
              <Copy />
            </button>
            <button
              v-if="generating"
              class="plain generate"
              :class="{ ml: !draft }"
              @click="draftJob?.abort()"
            >
              <Square :size="13" />停止生成
            </button>
            <button
              v-else
              class="plain generate"
              :class="{ ml: !draft }"
              :disabled="
                busy ||
                !repo.files.length ||
                !!conflicts.length ||
                (merging && !staged.length) ||
                (repo.svn && !svnFiles.length)
              "
              :title="
                '将' +
                scope +
                '变更的文件名和差异片段发送给 Codex，生成中文提交说明' +
                (draft ? '并替换当前草稿' : '')
              "
              @click="generate"
            >
              <Sparkles :size="15" />AI 生成
            </button>
          </div>
          <textarea
            v-model="draft"
            :readonly="restoring || generating || writing"
            :placeholder="generating ? 'Codex 正在生成…' : merging ? '留空使用默认合并说明' : '描述本次变更…'"
            rows="3"
            aria-label="提交说明"
            @input="generatedNote = replacedDraft = ''"
            @keydown.ctrl.enter.prevent="!$event.isComposing && (repo.svn ? svnActions : actions)?.activate()"
          />
          <small class="hint truncate" :title="hint">{{ hint }}</small>
          <SvnActions
            v-if="repo.svn"
            :key="repo.root"
            ref="svnActions"
            :repo="repo"
            :busy="busy"
            :draft="draft"
            :checked="svnFiles"
            :filtered="!!search.trim()"
            :hidden-count="svnFiles.filter((f) => !matches(f)).length"
            @check="checkFiles"
            @start="startSvn"
            @finish="finishSvn"
            @conflicts="showConflicts"
          />
          <GitActions
            v-else
            ref="actions"
            :key="draftKey + '|' + repo.upstream + '|' + repo.operation"
            :repo="repo"
            :busy="busy"
            :draft="draft"
            :running="running"
            @run="write"
            @conflicts="showConflicts"
          />
          <div v-if="problem" class="problem row" role="alert">
            <span class="scroll">{{ problem }}</span><button
              class="icon"
              title="关闭提示"
              @click="problem = ''"
            >
              <X />
            </button>
          </div>
        </div>
        <label v-if="repo.files.length" class="searchbar">
          <Search /><input
            v-model="search"
            placeholder="筛选文件"
            aria-label="筛选文件"
            @keydown.esc="search = ''"
          />
          <button v-if="search" class="icon" title="清空筛选" @click="search = ''"><X /></button>
        </label>
        <div class="file-list scroll">
          <GitChanges
            v-for="(files, i) in groups"
            :key="repo.root + i"
            :files="files"
            :conflicts="i === 0"
            :locked="merging"
            :allow-discard="i === 2 && !repo.operation"
            :filtered="!!search.trim()"
            :staged="i === 1"
            :checked="repo.svn ? checked : undefined"
            :batch-count="i === 1 ? staged.length : stageable.length"
            :selected="selected"
            :disabled="busy"
            @select="selected = fileKey($event)"
            @stage="write"
            @check="checkFiles"
            @add-directory="svnActions?.ask('add', [$event])"
            @discard="repo.svn ? svnActions?.ask('revert', $event) : askDiscard($event)"
            @context="
              (event, path) =>
                repo?.svn ? svnActions?.context(event, path, files) : ignoreMenu?.open(event, path)
            "
            @batch="askBatch(i === 1 ? 'unstageAll' : 'stageAll')"
          />
          <div v-if="!repo.files.length" class="no-rows">没有更改</div>
          <div v-else-if="!groups.some((g) => g.length)" class="no-rows">没有匹配的文件</div>
        </div>
      </section>
      <GitConflict
        v-if="selectedFile?.kind === 'U' && !(repo.svn && selectedFile.blocked)"
        :key="repo.root + selected"
        :repo="repo"
        :path="selectedFile.path"
        :busy="busy"
        :edits="edits"
        @resolve="write"
      />
      <GitDiff
        v-else-if="selectedFile"
        :key="repo.root + selected"
        :root="repo.root"
        :file="selectedFile"
        :svn-version="repo.svn ? repo.version : undefined"
      />
      <div v-else class="empty clean">
        <CheckCheck v-if="!repo.files.length" :size="32" /><GitPullRequest v-else :size="32" />
        <h3>{{ repo.files.length ? '选择文件查看差异' : merging ? '冲突已解决' : '工作区干净' }}</h3>
        <span v-if="!repo.files.length">{{
          repo.svn
            ? '工作副本没有未提交的更改'
            : merging
              ? '点击「完成合并」记录合并结果'
              : '当前分支没有未提交的更改'
        }}</span>
      </div>
      <GitIgnore
        v-if="!repo.svn && !repo.operation"
        ref="ignoreMenu"
        :repo="repo"
        :disabled="busy"
        @save="write"
      />
      <dialog ref="confirm" @click.self="confirm?.close()" @close="discardJob?.abort()">
        <div class="modal">
          <div class="row modal-title">
            <Undo2 v-if="discard" :size="20" class="red" />
            <GitCommitHorizontal v-else :size="20" />
            <h3>{{ discard ? '撤销未暂存更改' : confirmLabel }}？</h3>
          </div>
          <p class="truncate" :title="repo.root">{{ repo.root }}</p>
          <p v-if="discard" class="stage-notice">
            将以下 {{ confirmFiles.length }} 个文件恢复到暂存区版本。已暂存的内容和未跟踪文件不受影响。
            <strong class="red">未暂存的修改将丢失，无法撤回。</strong>
          </p>
          <p v-else class="stage-notice">
            将{{ confirming === 'stageAll' ? '暂存' : '取消暂存' }}以下 {{ confirmFiles.length }} 个文件，其中
            {{ hiddenCount }} 个被当前筛选隐藏。
          </p>
          <ul class="scroll">
            <li v-for="f in confirmFiles" :key="f.path">
              <template v-if="discard">{{ f.kind === 'D' ? '恢复文件' : '撤销修改' }} · </template>
              <template v-else-if="f.from">{{ f.from }} → </template>
              {{ f.path }}
            </li>
          </ul>
          <div class="row dialog-actions">
            <button class="secondary ml" autofocus @click="confirm?.close()">取消</button>
            <button
              v-if="discard"
              class="secondary discard-confirm"
              :disabled="!discard.stamp"
              @click="confirmWrite"
            >
              {{ discard.stamp ? '确认撤销' : '正在核对文件…' }}
            </button>
            <button v-else class="primary" @click="confirmWrite">确认{{ confirmLabel }}</button>
          </div>
        </div>
      </dialog>
    </template>
  </section>
</template>

<style scoped>
.git-view {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-columns: clamp(238px, 21vw, 332px) minmax(0, 1fr);
  container-type: inline-size;
}
.repo-bar {
  grid-column: 1/-1;
  min-width: 0;
  gap: 12px;
  height: 51px;
  border-bottom: 1px solid var(--border);
  padding: 0 16px;
  background: linear-gradient(105deg, var(--highlight), var(--side) 72%);
}
.repo-modes {
  flex-shrink: 0;
}
.repo-bar :deep(.choice-trigger.field) {
  flex: none;
  width: auto;
  padding: 5px 9px;
  gap: 6px;
  background: var(--surface);
  border-radius: var(--radius-button);
}
.repo-bar :deep(.choice-trigger.field:hover) {
  background: var(--hover);
}
.repo-bar.mixed .branch-name {
  max-width: 20%;
}
.repo-bar :deep(.choice-trigger.project) {
  max-width: 40%;
  color: var(--text);
  background: var(--surface);
  border-radius: var(--radius-pill);
  padding-inline: 11px;
  font-weight: 550;
}
.repo-path,
.branch-name {
  font-size: 12px;
  color: var(--muted);
}
.branch-name {
  gap: 5px;
  max-width: 30%;
  flex-shrink: 0;
  color: var(--normal);
}
.branch-name svg {
  color: var(--accent);
}
.git-changes {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border-right: 1px solid var(--border);
  background: var(--side);
}
.message {
  padding: 9px 13px 13px;
  border-bottom: 1px solid var(--border);
}
.caption {
  font-size: 13px;
  gap: 4px;
  margin-bottom: 6px;
  min-height: 30px;
}
.caption .icon {
  height: 24px;
  width: 24px;
}
.caption .icon svg {
  width: 14px;
}
.generate {
  color: var(--accent);
  font-size: 12px;
  gap: 5px;
}
.caption strong {
  font-weight: 600;
}
.message textarea {
  border: 1px solid var(--edge);
  padding: 8px 10px;
  line-height: 1.55;
  font-size: 13px;
  border-radius: var(--radius-menu);
  background: var(--surface);
  field-sizing: content;
  min-height: 76px;
  max-height: min(205px, 24vh);
}
.message textarea:focus {
  border-color: var(--accent);
}
.hint {
  display: block;
  font-size: 12px;
  color: var(--muted);
  margin: 6px 0 9px;
}
.problem {
  align-items: flex-start;
  margin-top: 7px;
  font-size: 12px;
  gap: 5px;
  color: var(--red);
}
.problem span {
  max-height: 12vh;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
.problem .icon {
  width: 20px;
  height: 20px;
}
.stage-notice {
  margin-top: 14px;
  line-height: 1.7;
}
.stage-notice strong {
  display: block;
  font-weight: 550;
}
.dialog-actions .discard-confirm {
  color: var(--red);
  border-color: color-mix(in srgb, var(--red) 40%, transparent);
  background: color-mix(in srgb, var(--red) 10%, transparent);
}
.discard-confirm:not(:disabled):hover {
  background: color-mix(in srgb, var(--red) 20%, transparent);
}
.searchbar {
  margin: 12px 13px 6px;
  flex-shrink: 0;
  background: var(--surface);
  height: 32px;
  padding: 0 8px;
  gap: 6px;
  border-color: var(--border);
}
.searchbar .icon {
  width: 20px;
  height: 20px;
}
.file-list {
  flex: 1;
  padding-bottom: 10px;
}
.empty {
  background: var(--field);
  grid-column: 1/-1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 13px;
  padding: 26px;
  color: var(--muted);
  font-size: 13px;
  text-align: center;
  overflow-wrap: anywhere;
}
.empty h3 {
  font-size: 16px;
  font-weight: 550;
  color: var(--normal);
  max-width: min(540px, 100%);
}
.clean {
  grid-column: 2;
}
.clean svg {
  color: var(--green);
  padding: 14px;
  width: 61px;
  height: 61px;
  background: color-mix(in srgb, var(--green) 10%, transparent);
  border-radius: var(--radius-composer);
}
.modal {
  color: var(--normal);
  font-size: 13px;
}
.modal h3 {
  white-space: normal;
  overflow-wrap: anywhere;
}
.modal ul {
  margin: 14px 0;
  padding-left: 18px;
  line-height: 1.7;
  max-height: 23vh;
  overflow-wrap: anywhere;
}
@container (max-width:760px) {
  .repo-bar {
    gap: 7px;
    padding: 0 8px;
  }
  .git-changes .message {
    padding: 6px 10px 10px;
  }
  .repo-path {
    display: none;
  }
}
@container (max-width:680px) {
  .repo-bar {
    height: auto;
    min-height: 51px;
    flex-wrap: wrap;
    padding-block: 6px;
  }
  .repo-modes {
    order: 1;
    margin-left: 0;
  }
  .repo-modes + button {
    margin-left: auto;
  }
}
</style>
