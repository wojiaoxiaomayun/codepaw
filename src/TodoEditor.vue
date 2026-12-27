<script lang="ts">
import type { Draft } from './draft'
import type { SessionConfig } from './defaults'
import type { TodoTarget } from './todos'

// Keep unfinished entries per scope in this window only.
type Entry = { roleId?: string; draft: Draft; selection: string; config: SessionConfig; thread?: TodoTarget }
const drafts = new Map<string, Entry>()
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronDown, Inbox, MessageSquare, Play, Plus, X } from 'lucide-vue-next'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import DraftInput from './DraftInput.vue'
import GitBranchPicker from './GitBranchPicker.vue'
import ExecutionRole from './ExecutionRole.vue'
import SessionOptions from './SessionOptions.vue'
import TodoThreadMenu from './TodoThreadMenu.vue'
import {
  connected,
  message,
  nameOf,
  projectFilter,
  same,
  selectedGroup,
  sessionDefaults,
  toast,
} from './board'
import { emptyDraft, hasDraft, reading } from './draft'
import { projectOptions } from './projectOptions'
import { saveTodo, todoDraft, type Todo } from './todos'
import { executeTodo } from './todoRuns'

const props = defineProps<{ item?: Todo; draftKey?: string; execute?: boolean }>()
const emit = defineEmits<{ saved: []; cancel: []; new: [cwd: string] }>()
const entry = ref<Entry>(
  (props.draftKey && drafts.get(props.draftKey)) || {
    roleId: props.item?.roleId,
    draft: emptyDraft(),
    selection: props.item?.cwd || '',
    thread: props.item?.target,
    config: { ...(props.item?.options || sessionDefaults.value) },
  },
)
const root = ref<HTMLDivElement>()
const projectMenu = ref<InstanceType<typeof ChoiceMenu>>()
const loading = ref(!!props.item)
const saving = ref(false)
const group = computed(() => (props.item ? undefined : selectedGroup.value))
const fixed = computed(() => (props.item ? '' : projectFilter.value))
const options = computed<Choice[]>(() => {
  const scope = group.value
  if (scope) return projectOptions.value.filter((option) => option.group?.id === scope.id)
  if (props.execute) return projectOptions.value
  return [{ value: '', label: '未关联项目', icon: Inbox }, ...projectOptions.value]
})
const target = computed(() => {
  if (fixed.value) return fixed.value
  if (group.value?.paths.length === 1) return group.value.paths[0]
  return options.value.find((o) => same(o.value, entry.value.selection))?.value || ''
})
watch(
  target,
  (cwd, previous) => {
    if (!same(cwd, previous ?? entry.value.selection)) entry.value.thread = undefined
  },
  { immediate: true },
)
function selectThread(thread?: TodoTarget) {
  entry.value.selection = target.value
  entry.value.thread = thread
}
let chooseThreadNext = false
function chooseProject(thenThread = false) {
  chooseThreadNext = thenThread
  void projectMenu.value?.open()
}
const valid = computed(
  () =>
    !loading.value &&
    !saving.value &&
    hasDraft(entry.value.draft) &&
    !reading(entry.value.draft) &&
    ((!group.value && !props.execute) || !!target.value) &&
    (!props.execute || connected.value),
)
async function select(path: string) {
  const openThreadMenu = chooseThreadNext
  if (group.value && !group.value.paths.some((p) => same(p, path))) return toast('请选择分组内的项目')
  entry.value.selection = path
  if (openThreadMenu && path) {
    await nextTick()
    root.value?.querySelector<HTMLButtonElement>('.choice-trigger.thread')?.click()
  }
}

async function submit() {
  if (!valid.value) return
  saving.value = true
  try {
    const saved = await saveTodo(
      entry.value.draft,
      target.value,
      entry.value.config,
      props.item,
      entry.value.thread,
      entry.value.roleId || '',
    )
    if (props.execute) executeTodo(saved)
    else if (props.item && !same(props.item.cwd, saved.cwd))
      toast(saved.cwd ? '已移至 ' + nameOf(saved.cwd) : '已移至未关联项目')
    if (props.draftKey) drafts.delete(props.draftKey)
    entry.value.draft = emptyDraft()
    entry.value.roleId = undefined
    saving.value = false
    emit('saved')
    if (!props.item) {
      await nextTick()
      root.value?.querySelector<HTMLElement>('textarea, .ProseMirror')?.focus()
    }
  } catch (e) {
    toast(message(e))
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  if (!props.item) return
  try {
    entry.value.draft = await todoDraft(props.item)
    loading.value = false
    await nextTick()
    root.value?.scrollIntoView({ block: 'nearest' })
    if (props.execute) chooseProject()
    else root.value?.querySelector<HTMLElement>('textarea, .ProseMirror')?.focus()
  } catch (e) {
    toast(message(e))
    emit('cancel')
  }
})
onBeforeUnmount(() => {
  if (!props.draftKey) return
  if (hasDraft(entry.value.draft)) drafts.set(props.draftKey, entry.value)
  else drafts.delete(props.draftKey)
})
</script>

<template>
  <div
    ref="root"
    class="todo-editor"
    :class="{ editing: item }"
    @keydown.esc="item && !$event.isComposing && emit('cancel')"
  >
    <div v-if="item" class="edit-caption row">
      {{ execute ? '选择执行项目' : '编辑待办' }}
      <button class="icon ml" title="取消编辑" @click="emit('cancel')"><X /></button>
    </div>
    <div v-if="!loading" class="todo-targets row" :inert="saving">
      <ChoiceMenu
        v-if="!fixed"
        ref="projectMenu"
        kind="project"
        label="归属项目"
        :options="options"
        :value="target"
        :caption="(group || execute) && !target ? '选择项目' : undefined"
        @change="select"
        @dismiss="chooseThreadNext = false"
      />
      <GitBranchPicker v-if="target" :cwd="target" />
      <TodoThreadMenu
        v-if="target"
        :key="target"
        :cwd="target"
        :target="entry.thread"
        :previous="item && same(item.cwd, target) ? item.run?.threadId : undefined"
        @change="selectThread"
      />
      <button v-else class="control" title="先选项目，再选择执行会话" @click="chooseProject(true)">
        <MessageSquare :size="15" />选择会话<ChevronDown :size="13" />
      </button>
      <ExecutionRole v-model="entry.roleId" :draft="entry.draft" />
    </div>
    <DraftInput
      no-app-skill
      v-if="!loading"
      :draft="entry.draft"
      :cwd="target"
      :inert="saving"
      :label="item ? '编辑待办内容' : '新待办内容'"
      hint="描述待办，@ 引用文件或会话，/ 查看命令"
      @project="select"
      @new="emit('new', target)"
      @submit="submit"
    >
      <SessionOptions
        v-model:model="entry.config.model"
        v-model:effort="entry.config.effort"
        v-model:access="entry.config.access"
        :history="!!entry.thread"
      />
      <button class="primary ml" :disabled="!valid" @click="submit">
        <Play v-if="execute" :size="14" /><Check v-else-if="item" :size="15" /><Plus v-else :size="15" />
        {{ execute ? '保存并执行' : item ? '保存' : '添加' }}
      </button>
    </DraftInput>
  </div>
</template>

<style scoped>
.todo-editor {
  width: 100%;
  min-width: 0;
}
.edit-caption {
  color: var(--muted);
  font-size: 13px;
  margin: 0 0 5px 3px;
}
.todo-targets {
  margin-bottom: 8px;
  flex-wrap: wrap;
}
.todo-targets :deep(.control) {
  border-radius: var(--radius-pill);
  padding-inline: 10px;
  background: var(--raised);
  color: var(--normal);
}
.todo-targets :deep(.choice-trigger.project) {
  max-width: 45%;
}
.todo-targets :deep(.choice-trigger.thread) {
  flex-shrink: 1;
  max-width: 100%;
}
.todo-editor :deep(.entry) {
  --draft-size: var(--type-ui);
  box-shadow: none;
  padding: 13px 13px 10px;
  border-radius: var(--radius-editor);
}
.todo-editor :deep(textarea) {
  min-height: 44px;
  max-height: min(150px, 20vh);
}
.todo-editor :deep(.entry-tools) {
  flex-wrap: wrap;
  gap: 4px;
}
.todo-editor :deep(.entry-tools .shortcut) {
  display: flex;
}
.todo-editor :deep(.choice-trigger.model) {
  max-width: min(214px, 45cqw);
}
.primary {
  gap: 5px;
  padding: 7px 13px;
}
@container (max-width:710px) {
  .todo-editor :deep(.entry-tools) {
    column-gap: var(--item-gap);
  }
  .todo-editor :deep(.control) {
    font-size: 12px;
    padding: 5px;
    gap: 4px;
  }
}
</style>
