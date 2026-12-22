<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { MessageSquare, MessageSquarePlus } from 'lucide-vue-next'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import { connected, listThreads, message, same, shortTime, titleOf, type Thread } from './board'
import { threadChoices } from './threadReferences'
import type { TodoTarget } from './todos'

const props = defineProps<{ cwd: string; target?: TodoTarget; previous?: string; compact?: boolean }>()
const emit = defineEmits<{ change: [target?: TodoTarget] }>()
const query = ref<string>()
const history = ref<Thread[]>([])
const cursor = ref('')
const status = ref('')
let generation = 0
let timer: ReturnType<typeof setTimeout>

function reset() {
  clearTimeout(timer)
  generation++
  query.value = undefined
  history.value = []
  cursor.value = ''
  status.value = ''
}
onBeforeUnmount(reset)

function search(value: string) {
  reset()
  query.value = value
  status.value = '正在查找会话…'
  if (value) timer = setTimeout(load, 200)
  else void load()
}
async function load() {
  const seq = ++generation
  status.value = '正在读取会话…'
  try {
    if (!connected.value) throw new Error('连接 Codex 后可查看历史会话')
    const page = await listThreads(query.value || '', props.cwd, cursor.value || undefined)
    if (seq !== generation) return
    history.value.push(...page.data.filter((t) => t.cwd && same(t.cwd, props.cwd)))
    cursor.value = page.nextCursor || ''
    status.value = ''
  } catch (e) {
    if (seq === generation) status.value = message(e)
  }
}

const choices = computed<Choice[]>(() => {
  const create = { value: '', label: '新建会话', icon: MessageSquarePlus }
  const target = props.target
  if (query.value === undefined)
    return target ? [{ value: target.id, label: target.title, icon: MessageSquare }] : [create]
  const options: Choice[] = query.value ? [] : [create]
  const threads = threadChoices(history.value, query.value.toLowerCase(), props.cwd)
  const rows = new Map<string, Choice>()
  for (const t of threads) {
    if (!t.cwd || !same(t.cwd, props.cwd)) continue
    rows.set(t.id, {
      value: t.id,
      label: titleOf(t),
      icon: MessageSquare,
      tag:
        t.active || t.status?.type === 'active'
          ? '运行中'
          : t.opened
            ? '已打开'
            : t.updatedAt
              ? shortTime(t.updatedAt)
              : '',
    })
  }
  // Keep the saved selection and the previous run reachable even on later pages.
  if (!query.value) {
    for (const id of new Set([target?.id, props.previous])) {
      if (!id) continue
      const row: Choice = rows.get(id) || {
        value: id,
        label: target?.id === id ? target.title : '上次执行的会话',
        icon: MessageSquare,
      }
      options.push({ ...row, tag: id === props.previous ? '上次执行' : row.tag })
      rows.delete(id)
    }
  }
  return [...options, ...rows.values()]
})
function select(id: string) {
  const option = choices.value.find((o) => o.value === id)
  if (option) emit('change', id ? { id, title: option.label } : undefined)
}
</script>

<template>
  <ChoiceMenu
    kind="thread"
    label="选择执行会话"
    :compact="compact"
    :options="choices"
    :value="target?.id || ''"
    :caption="target?.title || '新建会话'"
    :status="status || (query === '' && choices.length === 1 && !cursor ? '本项目暂无历史会话' : '')"
    :more="!!cursor"
    @change="select"
    @search="search"
    @more="load"
    @dismiss="reset"
  />
</template>
