<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Cable, Library, Sparkles, X } from 'lucide-vue-next'
import McpAdd from './McpAdd.vue'
import ChoiceMenu from './ChoiceMenu.vue'
import { byId, folderPath, ordinaryResources, librarySkills, matches } from './resources'

const ids = defineModel<string[]>({ required: true })
const text = defineModel<string>('text', { required: true })
const props = defineProps<{
  inputId: string
  placeholder: string
  exclude?: string
  required?: boolean
  allowApp?: boolean
}>()
const skills = computed(() => librarySkills.value.filter((r) => props.allowApp || !r.builtin))
const linked = computed(() =>
  ids.value.map((id) => {
    const r = byId(id)
    const type = r?.skill ? '技能' : r?.mcp ? 'MCP' : '资源'
    return {
      id,
      type,
      icon: r?.skill ? Sparkles : r?.mcp ? Cable : Library,
      name: r?.name || '引用失效',
      title: [folderPath(r?.parent || ''), r?.name].filter(Boolean).join(' / '),
    }
  }),
)
const choices = computed(() =>
  ordinaryResources.value
    .filter((r) => r.id !== props.exclude && !ids.value.includes(r.id))
    .map((r) => ({
      value: r.id,
      label: r.name,
      hint: [folderPath(r.parent), r.tags].filter(Boolean).join(' · '),
    })),
)
const skillChoices = computed(() =>
  skills.value
    .filter((r) => !ids.value.includes(r.id))
    .map((r) => ({
      value: r.id,
      label: r.name,
      hint: r.skill?.description,
      keywords: r.tags,
      icon: Sparkles,
    })),
)
const instructions = ref<HTMLTextAreaElement>()
const mention = ref<{ start: number; end: number; skill: boolean; query: string }>()
const pointer = ref(0)
function inspectMention() {
  const area = instructions.value
  if (!area) return
  const end = area.selectionEnd
  const token = area.selectionStart === end && area.value.slice(0, end).match(/([@$])([^\s@$]*)$/u)
  pointer.value = 0
  mention.value = token
    ? { start: end - token[0].length, end, skill: token[1] === '$', query: token[2] }
    : undefined
}
const suggestions = computed(() => {
  const token = mention.value
  if (!token) return []
  return (token.skill ? skills.value : ordinaryResources.value)
    .filter((r) => r.id !== props.exclude && !ids.value.includes(r.id) && matches(r, token.query))
    .slice(0, 8)
})
function addRef(id: string) {
  const token = mention.value
  if (!token) return
  text.value = text.value.slice(0, token.start) + text.value.slice(token.end)
  mention.value = undefined
  if (!ids.value.includes(id)) ids.value = [...ids.value, id]
  nextTick(() => {
    instructions.value?.focus()
    instructions.value?.setSelectionRange(token.start, token.start)
  })
}
function mentionKey(e: KeyboardEvent) {
  const count = suggestions.value.length
  if (!count || e.isComposing || e.keyCode === 229 || e.shiftKey || e.ctrlKey || e.metaKey) return
  if (!['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  if (e.key === 'Escape') mention.value = undefined
  else if (e.key === 'Enter' || e.key === 'Tab')
    addRef((suggestions.value[pointer.value] || suggestions.value[0]).id)
  else pointer.value = (pointer.value + (e.key === 'ArrowUp' ? -1 : 1) + count) % count
}
</script>
<template>
  <div class="instructions">
    <textarea
      :id="inputId"
      ref="instructions"
      v-model="text"
      @input="inspectMention"
      @click="inspectMention"
      @keyup.left="inspectMention"
      @keyup.right="inspectMention"
      @keyup.home="inspectMention"
      @keyup.end="inspectMention"
      @keydown="mentionKey"
      @blur="mention = undefined"
      :rows="required ? 4 : 5"
      :required="required"
      :placeholder="placeholder"
    />
    <div v-if="suggestions.length" class="inline">
      <button
        v-for="(r, i) of suggestions"
        :key="r.id"
        :title="r.skill?.description"
        type="button"
        :class="['lib-chip', { 'reference-cursor': pointer === i }]"
        @pointermove="pointer = i"
        @mousedown.prevent
        @click="addRef(r.id)"
      >
        {{ r.skill ? '$' : '' }}{{ r.name }}
      </button>
    </div>
    <div v-if="ids.length || $slots.attachment" class="inline reference-blocks">
      <span class="reference-block" v-for="link in linked" :key="link.id">
        <span class="reference-kind"><component :is="link.icon" :size="15" />{{ link.type }}</span>
        <span class="truncate" :title="link.title">{{ link.name }}</span>
        <button
          type="button"
          title="移除引用"
          :aria-label="'移除' + link.type + ' ' + link.name"
          @click="ids = ids.filter((id) => id !== link.id)"
        >
          <X :size="15" />
        </button>
      </span>
      <slot name="attachment" />
    </div>
    <div class="inline">
      <ChoiceMenu
        kind="field"
        trigger-class="plain lib-add"
        label="引用资源"
        caption="选择资源"
        search-placeholder="搜索资源、分组或标签"
        value=""
        :options="choices"
        :status="!choices.length ? '暂无可添加的资源' : ''"
        @change="ids = [...ids, $event]"
      >
        <Library :size="15" />引用资源
      </ChoiceMenu>
      <ChoiceMenu
        kind="field"
        trigger-class="plain lib-add"
        label="添加技能"
        caption="资源库"
        search-placeholder="搜索技能、说明或标签"
        value=""
        :options="skillChoices"
        :status="!skillChoices.length ? '暂无可添加的资源库技能' : ''"
        @change="ids = [...ids, $event]"
      >
        <Sparkles :size="15" />添加技能
      </ChoiceMenu>
      <McpAdd :ids="ids" @add="ids = [...ids, $event]" />
      <slot />
    </div>
    <slot name="panel" />
  </div>
</template>
<style scoped>
.reference-cursor {
  outline: 1px solid var(--accent);
  outline-offset: 1px;
}
</style>
