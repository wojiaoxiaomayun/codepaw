<script setup lang="ts">
import { roles, avatarOf } from './roles'
import RoleAvatar from './RoleAvatar.vue'
import { computed, ref } from 'vue'
import {
  Check,
  ArrowUpToLine,
  Clock3,
  X,
  Folder,
  Inbox,
  LoaderCircle,
  MessageCircleQuestion,
  MessageSquare,
  Paperclip,
  Pencil,
  Play,
  ShieldAlert,
  Trash2,
} from 'lucide-vue-next'
import { color, connected, message, nameOf, navigate, projectFilter, sessionDefaults, toast } from './board'
import { isRunning, removeTodo, setTodoTarget, toggleTodo, type Todo, type TodoTarget } from './todos'
import { changeQueue, hasConversation, openTodo, paused, heldProjects, startingTodos } from './todoRuns'
import { normalize } from './groups'
import { openReference } from './threadReferences'
import { shortLabel } from './textPreview'
import { pastePreview } from './pastes'
import TodoThreadMenu from './TodoThreadMenu.vue'

const props = defineProps<{ item: Todo; duplicate: boolean; position?: number }>()
const emit = defineEmits<{ edit: []; run: [] }>()
const busy = computed(() => isRunning(props.item))
const executionRole = computed(() => roles.value.find((r) => r.id === props.item.roleId))
const starting = computed(() => startingTodos.has(props.item.id))
const held = computed(() => heldProjects.has(normalize(props.item.cwd)))
const waiting = computed(() => props.item.run?.status === 'waiting')
const linked = computed(() => hasConversation(props.item))
const label = computed(() =>
  shortLabel(
    pastePreview(props.item.title, props.item.pastes) || props.item.files?.names.join('、') || '待办',
  ),
)
const options = computed(() => props.item.options || sessionDefaults.value)
const confirm = ref(false)
async function chooseSession(target?: TodoTarget) {
  try {
    await setTodoTarget(props.item, target)
  } catch (e) {
    toast(message(e))
  }
}
async function change(remove = false) {
  try {
    if (remove) await removeTodo(props.item)
    else await toggleTodo(props.item)
  } catch (e) {
    toast(message(e))
  }
}
</script>

<template>
  <li :id="'todo-' + item.id" class="todo-row" :class="{ done: item.done }" @keydown.esc="confirm = false">
    <div class="card-body row">
      <Clock3 v-if="item.queue" class="accent" :size="17" />
      <MessageCircleQuestion v-else-if="waiting" class="waiting" :size="17" />
      <LoaderCircle v-else-if="busy" class="spin" :size="17" />
      <button
        v-else
        class="todo-check"
        role="checkbox"
        :aria-checked="item.done"
        :aria-label="label"
        :title="item.done ? '标为未完成' : '标为已完成'"
        @click="change()"
      >
        <Check :size="12" />
      </button>
      <button
        class="todo-title"
        :title="label"
        @click="linked ? openTodo(item) : !item.queue && emit('edit')"
      >
        {{ label }}
      </button>
    </div>
    <div class="meta row" v-if="!projectFilter || item.files || options.access === 'full'">
      <template v-if="!projectFilter">
        <button
          v-if="item.cwd"
          class="group-link"
          :title="item.cwd"
          @click="navigate('todos', { project: item.cwd })"
        >
          <Folder :size="13" :style="{ color: color(item.cwd) }" />
          <span class="truncate">{{ duplicate ? item.cwd : nameOf(item.cwd) }}</span>
        </button>
        <span v-else class="row"><Inbox :size="13" />未关联项目</span>
      </template>
      <span v-if="item.files" class="row" :title="item.files.names.join('\n')"
        ><Paperclip :size="12" />{{ item.files.names.length }}</span
      >
      <ShieldAlert
        v-if="options.access === 'full'"
        :size="14"
        class="warning"
        aria-label="完全访问权限"
        title="完全访问权限"
      />
    </div>
    <div class="row run-role" v-if="executionRole || item.run?.role">
      <span
        v-if="executionRole && (!item.run?.role || item.run.role.revision !== executionRole.revision)"
        class="row"
        ><RoleAvatar :avatar="avatarOf(executionRole)" :size="17" /><span class="truncate"
          >{{ executionRole.name }}{{ executionRole.archived ? ' · 已归档' : '' }}</span
        ></span
      >
      <span v-if="item.run?.role" class="row" :title="item.run.role.revision"
        ><RoleAvatar :avatar="item.run.role.avatar" :size="17" /><span class="truncate"
          >{{ isRunning(item) ? '执行中' : '上次' }} · {{ item.run.role.name }} ·
          {{ item.run.role.revision.slice(0, 8) }}</span
        ></span
      >
    </div>
    <button
      v-if="item.target"
      class="target-link"
      :title="'执行会话 · ' + item.target.title"
      @click="item.run?.threadId === item.target.id ? openTodo(item) : openReference(item.target.id)"
    >
      <MessageSquare :size="12" /><span class="truncate">{{ item.target.title }}</span>
    </button>
    <p v-if="!item.done && !item.queue && item.run?.error" class="error" :title="item.run.error">
      {{ item.run.error }}
    </p>
    <div v-if="item.queue" class="row foot">
      <span
        class="truncate queue-label"
        :title="held ? '上一条任务失败或停止，请在队列栏继续此项目' : '同一项目依次执行'"
      >
        {{
          starting
            ? '启动中…'
            : held
              ? '项目已暂停'
              : paused
                ? '已暂停 · ' + position
                : '排队中 · ' + position
        }}
      </span>
      <button
        class="icon ml"
        title="移到队首"
        :disabled="starting || position === 1"
        @click="changeQueue(item, true)"
      >
        <ArrowUpToLine />
      </button>
      <button class="icon" title="取消排队" :disabled="starting" @click="changeQueue(item)"><X /></button>
    </div>
    <div v-else-if="confirm && !busy" class="row foot">
      <button class="plain ml" @click="confirm = false">取消</button>
      <button class="plain danger" @click="change(true)">确认删除</button>
    </div>
    <div v-else class="row foot">
      <template v-if="!busy">
        <button class="icon" title="编辑待办" @click="emit('edit')"><Pencil /></button>
        <button class="icon danger" title="删除待办" @click="confirm = true"><Trash2 /></button>
        <button
          v-if="linked && item.target?.id !== item.run?.threadId"
          class="icon"
          title="查看会话"
          @click="openTodo(item)"
        >
          <MessageSquare />
        </button>
        <div class="run-actions row ml" :class="{ split: item.cwd }">
          <button
            class="run"
            :disabled="!connected"
            :title="
              !connected
                ? '请先连接 Codex'
                : (item.target
                    ? '继续会话 · ' + item.target.title
                    : item.cwd
                      ? '新建会话并执行 · ' + item.cwd
                      : '先选择项目再执行') +
                  ' · ' +
                  (options.model || '默认模型') +
                  ' · ' +
                  { full: '完全访问', workspace: '项目编辑', 'read-only': '只读' }[options.access]
            "
            @click="emit('run')"
          >
            <Play :size="12" fill="currentColor" />{{ item.done ? '重新执行' : '执行' }}
          </button>
          <TodoThreadMenu
            v-if="item.cwd"
            :key="item.cwd"
            compact
            :cwd="item.cwd"
            :target="item.target"
            :previous="item.run?.threadId"
            @change="chooseSession"
          />
        </div>
      </template>
      <button v-else class="run ml" :class="{ waiting }" @click="openTodo(item)">
        <MessageSquare :size="14" />{{ waiting ? '去回复' : '查看会话' }}
      </button>
    </div>
  </li>
</template>

<style scoped>
.run-role {
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--muted);
  gap: 8px;
  margin-block: 6px;
}
.run-role .row {
  min-width: 0;
  gap: 5px;
}
.queue-label {
  color: var(--accent);
  font-size: 12px;
}
.todo-row {
  list-style: none;
  color: var(--text);
  border: 1px solid var(--border);
  background: var(--surface);
  padding: 13px 12px 9px;
  border-radius: var(--radius-card);
  min-width: 0;
  transition: border-color 160ms;
}
.todo-row:hover {
  border-color: color-mix(in srgb, var(--lane-color) 48%, var(--edge));
}
.card-body {
  align-items: flex-start;
  gap: 9px;
}
.card-body > :first-child {
  margin-top: 3px;
  flex-shrink: 0;
}
.todo-check {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 1.5px solid var(--dim);
  color: transparent;
}
.todo-check svg {
  stroke-width: 2.7;
}
.done .todo-check {
  color: var(--ink);
  background: var(--green);
  border-color: var(--green);
}
.todo-check:hover:not(:disabled) {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--highlight);
}
.todo-title,
.error {
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: pre-wrap;
  text-align: left;
  overflow-wrap: anywhere;
  min-width: 0;
}
.todo-title {
  font-size: var(--type-item);
  line-height: 1.6;
  text-wrap-style: pretty;
}
.todo-title:hover:not(:disabled) {
  color: var(--accent);
  background: transparent;
}
.done .todo-title {
  color: var(--muted);
  text-decoration: line-through;
}
.meta {
  margin-top: 9px;
  gap: 9px;
  color: var(--dim);
  font-size: 12px;
}
.meta .row,
.group-link {
  gap: 4px;
}
.target-link {
  max-width: 100%;
  color: var(--muted);
  font-size: 12px;
  gap: 5px;
  margin-top: 6px;
}
.target-link:hover:not(:disabled) {
  color: var(--accent);
  background: transparent;
}
.group-link {
  min-width: 0;
  max-width: 100%;
}
.warning,
.waiting {
  color: var(--amber);
}
.spin {
  color: var(--blue);
}
.error {
  font-size: 12px;
  -webkit-line-clamp: 2;
  color: var(--red);
  margin-top: 7px;
}
.foot {
  margin-top: 10px;
  gap: var(--item-gap);
  margin-left: -4px;
  min-height: 27px;
  flex-wrap: wrap;
  row-gap: 4px;
}
.foot .icon {
  width: 25px;
  height: 26px;
  color: var(--dim);
}
.icon svg {
  width: 14px;
  height: 14px;
}
.foot .icon:hover:not(:disabled) {
  color: var(--text);
}
.foot .danger:hover:not(:disabled),
.plain.danger {
  color: var(--red);
}
.run-actions {
  gap: 0;
}
.split .run {
  border-radius: var(--radius-pill) 0 0 var(--radius-pill);
  padding-right: 7px;
}
.run-actions :deep(.choice-trigger.thread) {
  padding: 0 5px;
  border-radius: 0 var(--radius-pill) var(--radius-pill) 0;
  align-self: stretch;
  background: var(--highlight);
  color: var(--accent);
  border-left: 1px solid color-mix(in srgb, var(--accent) 18%, transparent);
}
.run-actions :deep(.choice-trigger.thread .arrow) {
  color: inherit;
}
.run-actions :deep(.choice-trigger.thread:hover),
.run-actions :deep(.choice-trigger.thread.expanded) {
  background: color-mix(in srgb, var(--accent) 22%, transparent);
}
.run {
  border-radius: var(--radius-pill);
  padding: 5px 9px;
  color: var(--accent);
  background: var(--highlight);
  font-size: 12px;
  gap: 5px;
  font-weight: 500;
}
.run:hover:not(:disabled) {
  color: var(--ink);
  background: var(--accent);
}
.run.waiting {
  color: var(--amber);
  background: color-mix(in srgb, var(--amber) 12%, transparent);
}
</style>
