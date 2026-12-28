<script setup lang="ts">
import { computed, provide, ref } from 'vue'
import {
  ArrowUp,
  Check,
  ChevronDown,
  Circle,
  FileDiff,
  Folder,
  FolderOpen,
  GitCommitHorizontal,
  GripVertical,
  LoaderCircle,
  Maximize2,
  MessageCircleQuestion,
  Minus,
  Minimize2,
  Square,
  X,
} from 'lucide-vue-next'
import {
  closePane,
  color,
  connected,
  duration,
  enqueue,
  focus,
  interrupt,
  isTemporary,
  loadTurns,
  minimizePane,
  nameOf,
  navigate,
  now,
  openProjectFolder,
  send,
  state,
  stateLabel,
  steer,
  steerBlock,
  swap,
  turnReviewEdits,
  type Session,
} from './board'
import MessageStream from './MessageStream.vue'
import WorkingCat from './WorkingCat.vue'
import CommandRail from './CommandRail.vue'
import ResourceRole from './ResourceRole.vue'
import { blankResource, type Resource } from './resources'
import { addReplyToRole, replySessionKey } from './replyRole'
import ReplySelection from './ReplySelection.vue'
import GitBranchPicker from './GitBranchPicker.vue'
import { useGitPending } from './gitPending'
import ProjectPicker from './ProjectPicker.vue'
import { formatTurnTime } from './turnTiming'
import { stepTitle } from './execution'
import DraftInput from './DraftInput.vue'
import MessageQueue from './MessageQueue.vue'
import { hasDraft, reading } from './draft'
const composer = ref<InstanceType<typeof DraftInput>>()
const project = ref<InstanceType<typeof ProjectPicker>>()
const emit = defineEmits<{ new: []; temporary: []; actions: [event: MouseEvent]; project: [path: string] }>()
import ComposerOptions from './ComposerOptions.vue'
import RolePicker from './RolePicker.vue'
import { persistRole } from './roleTurns'
import AccessMenu from './AccessMenu.vue'
import Approval from './Approval.vue'
const props = defineProps<{ s: Session; solo: boolean; canZoom: boolean; compact: boolean }>()
const replyResource = ref<Resource>()
provide(replySessionKey, props.s.key)
provide(addReplyToRole, (text) => {
  const name = text
    .trim()
    .split('\n')[0]
    .replace(/^#+\s*/, '')
    .slice(0, 48)
  replyResource.value = { ...blankResource(), name, text }
})
const stream = ref<InstanceType<typeof MessageStream>>(),
  dragging = ref(false)
const changes = computed(() => turnReviewEdits(props.s))
const temporary = computed(() => isTemporary(props.s.cwd))
const pendingGit = useGitPending(() => props.s)
const progressLabel = computed(() => {
  if (!props.s.turnId) return '正在连接会话…'
  const step = props.s.items.findLast((i) => i.live && i.turnId === props.s.turnId)
  if (step?.type === 'imageGeneration') return ''
  return props.compact && step ? stepTitle(step) : '正在执行…'
})
function zoom() {
  if (props.canZoom) focus.value = props.solo ? '' : props.s.key
}
const ready = computed(() => connected.value && hasDraft(props.s.draft) && !reading(props.s.draft))
function submit() {
  const { s } = props
  if (!ready.value) return
  if (!s.cwd) {
    void project.value?.open()
    return
  }
  if (s.active || (s.queue.length && !s.queuePaused)) {
    enqueue(s)
    composer.value?.focus()
    return
  }
  if (s.sending || s.starting || s.loading || s.prompts.length) return
  stream.value?.toBottom()
  void send(s)
}
function guide() {
  if (!ready.value) return
  if (!steerBlock(props.s, props.s.draft)) stream.value?.toBottom()
  void steer(props.s)
  composer.value?.focus()
}
function addQuote(text: string) {
  const draft = props.s.draft
  draft.quotes ??= []
  draft.quotes.push({ text, comment: '' })
  composer.value?.focus()
}
function reopenQuestion() {
  const { s } = props
  if (!s.interruptedQuestion || s.active || s.prompts.length) return
  s.prompts.push(s.interruptedQuestion)
  s.interruptedQuestion = undefined
}
function drop(event: DragEvent) {
  dragging.value = false
  if (event.dataTransfer?.types.includes('application/x-codepaw-command')) return
  const id = event.dataTransfer?.getData('application/x-board')
  if (id) swap(id, props.s.key)
  else composer.value?.addDrop(event)
}
</script>

<template>
  <section
    class="pane"
    :id="s.key"
    :style="{ '--project': s.cwd ? color(s.cwd) : 'var(--accent)' }"
    :class="{ waiting: s.prompts.length, dragging }"
    @dragover.prevent="dragging = true"
    @dragleave="dragging = false"
    @drop.prevent="drop"
  >
    <div class="pane-head row" @dblclick="zoom">
      <div
        draggable="true"
        @dragstart="(e) => e.dataTransfer?.setData('application/x-board', s.key)"
        class="drag row"
        title="拖动交换位置"
      >
        <GripVertical :size="15" />
      </div>
      <div class="pane-heading">
        <strong class="truncate" :title="s.title">{{ s.title }}</strong>
        <button
          v-if="temporary"
          class="temporary-folder"
          :title="'打开临时会话目录 · ' + s.cwd"
          aria-label="打开临时会话目录"
          @dblclick.stop
          @click="openProjectFolder(s.cwd)"
        >
          <FolderOpen :size="14" /><span class="truncate">临时会话</span>
        </button>
        <small v-else class="row" :title="s.cwd"
          ><Folder :size="12" style="color: var(--project)" /><span class="truncate">{{
            nameOf(s.cwd)
          }}</span></small
        >
      </div>
      <div class="pane-state row ml">
        <div
          v-if="pendingGit"
          class="git-pending row"
          :class="{ clean: !pendingGit.total, conflicts: pendingGit.conflicts }"
          @dblclick.stop
        >
          <button
            class="git-open"
            :title="pendingGit.title"
            :aria-label="(pendingGit.svn ? '打开项目 SVN，' : '打开项目 Git，') + pendingGit.summary"
            @click="navigate('git', { project: s.cwd, fromSession: s.key })"
          >
            <GitCommitHorizontal :size="15" />
            <span v-if="pendingGit.total" class="git-count">{{ pendingGit.total }}</span>
          </button>
          <span v-if="pendingGit.svn" class="git-branch truncate" :title="pendingGit.title">{{
            pendingGit.branch
          }}</span>
          <GitBranchPicker v-else :cwd="s.cwd" :header-branch="pendingGit.branch" />
        </div>
        <span class="row status" :class="state(s)"><i class="dot" />{{ stateLabel(s) }}</span>
      </div>
      <span v-if="s.started" class="elapsed">{{ duration(s) }}</span>
      <div class="pane-actions row" @dblclick.stop>
        <button
          class="icon pane-open"
          title="会话操作"
          aria-label="会话操作"
          aria-haspopup="true"
          popovertarget="project-menu"
          :disabled="!s.cwd"
          @click.prevent="emit('actions', $event)"
        >
          <FolderOpen /><ChevronDown />
        </button>
        <button
          class="icon"
          title="最小化到 Dock"
          aria-label="最小化到 Dock"
          :aria-controls="'dock-' + s.key"
          @click="minimizePane(s, $event.detail === 0)"
        >
          <Minus />
        </button>
        <button v-if="canZoom" class="icon" @click="zoom" :title="solo ? '恢复平铺' : '最大化此会话'">
          <Minimize2 v-if="solo" /><Maximize2 v-else />
        </button>
        <button class="icon" title="收起会话，保留后台任务" @click="closePane(s)"><X /></button>
      </div>
    </div>
    <div class="body">
      <MessageStream ref="stream" :s="s" :compact="compact" :changes="changes">
        <details v-if="s.plan.length" class="plan" :open="s.active">
          <summary>
            执行计划 · {{ s.plan.filter((i) => i.status === 'completed').length }} / {{ s.plan.length }}
          </summary>
          <div class="row" v-for="(i, n) in s.plan" :key="n">
            <Check v-if="i.status === 'completed'" :size="14" class="accent" /><LoaderCircle
              v-else-if="i.status === 'inProgress'"
              :size="14"
              class="spin"
            /><Circle v-else :size="11" />{{ i.step }}
          </div>
        </details>
        <button
          v-if="s.interruptedQuestion && !s.active && !s.prompts.length"
          class="plain lit"
          @click="reopenQuestion"
        >
          <MessageCircleQuestion :size="15" />回复这个问题
        </button>
        <div class="progress row" v-if="s.active && !s.prompts.length && progressLabel">
          <WorkingCat />
          <span class="progress-copy row">
            <span class="truncate">{{ progressLabel }}</span>
            <span v-if="now - s.started >= 1000" class="progress-time">
              已用时 {{ formatTurnTime(now - s.started) }}
            </span>
          </span>
        </div>
        <div v-if="s.problem" class="error">
          {{ s.problem }}
          <button
            v-if="s.historyLoadFailed && !s.items.length && s.threadId && !s.active"
            class="plain"
            @click="loadTurns(s)"
          >
            重新读取
          </button>
        </div>
      </MessageStream>
      <CommandRail v-if="s.cwd && !temporary" :key="s.cwd" :cwd="s.cwd" />
    </div>
    <ReplySelection @add="addQuote" />
    <ResourceRole
      v-if="replyResource"
      :item="replyResource"
      reply
      :preferred="s.role?.id"
      @close="replyResource = undefined"
    />
    <Approval v-if="s.prompts.length" :p="s.prompts[0]" :key="s.prompts[0].id" :s="s" />
    <ProjectPicker
      v-if="!s.threadId && !temporary"
      ref="project"
      class="pane-targets"
      :cwd="s.cwd"
      :disabled="s.active || s.starting || reading(s.draft)"
      @change="emit('project', $event)"
      @temporary="emit('temporary')"
    />
    <GitBranchPicker
      v-else-if="!temporary && s.cwd && !s.items.length && !s.active && !s.loading && !s.turnTime"
      :cwd="s.cwd"
    />
    <DraftInput
      ref="composer"
      :cwd="s.cwd"
      :draft="s.draft"
      :session="s"
      @submit="submit"
      @steer="guide"
      @new="emit('new')"
      @project="emit('project', $event)"
      @diff="stream?.reviewCurrent()"
    >
      <template #before>
        <span class="composer-glow" aria-hidden="true"><i /></span>
        <MessageQueue v-if="s.queue.length" :s="s" @edit="composer?.focus()" />
        <div v-if="s.roleProblem" class="row lib-danger" role="alert">
          {{ s.roleProblem }}<button class="plain" @click="persistRole(s)">重试保存</button>
        </div>
      </template>
      <template #access>
        <AccessMenu v-model="s.access" toolbar :disabled="s.active" />
      </template>
      <template #role><RolePicker :draft="s.draft" :session="s" /></template>
      <template #settings>
        <ComposerOptions
          v-model:model="s.model"
          v-model:effort="s.effort"
          :disabled="s.active"
          :history="!!s.threadId"
        />
      </template>
      <template #actions>
        <button
          v-if="changes"
          class="plain changes"
          :class="{ 'large-counts': changes.additions > 9999 || changes.deletions > 9999 }"
          :title="`查看本轮变更 · +${changes.additions} -${changes.deletions}`"
          :aria-label="`查看本轮变更，新增 ${changes.additions} 行，删除 ${changes.deletions} 行`"
          aria-haspopup="dialog"
          @click="stream?.reviewCurrent()"
        >
          <FileDiff :size="14" /><span class="plus">+{{ changes.additions }}</span>
          <span class="minus">-{{ changes.deletions }}</span>
        </button>
      </template>
      <button v-if="s.active" class="send stop" :disabled="!s.turnId" @click="interrupt(s)" title="停止执行">
        <Square :size="11" fill="currentColor" />
      </button>
      <button
        v-else
        class="send"
        :disabled="!ready || s.loading || s.starting || !!s.sending || !!s.prompts.length"
        title="发送  Enter"
        @click="submit"
      >
        <ArrowUp :size="17" :stroke-width="2.6" />
      </button>
    </DraftInput>
    <span v-if="s.tokens" class="tokens" :title="s.tokens.toLocaleString() + ' tokens'">
      {{ s.tokens >= 1000 ? (s.tokens / 1000).toFixed(1) + 'k' : s.tokens }} tokens
    </span>
  </section>
</template>
