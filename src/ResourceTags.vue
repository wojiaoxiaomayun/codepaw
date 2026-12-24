<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { X } from 'lucide-vue-next'

const value = defineModel<string>({ required: true })
const props = defineProps<{ editable?: boolean; compact?: boolean }>()
const id = useId()
const input = ref<HTMLInputElement>()
const pending = ref('')
const split = (text: string) => text.split(/[\s,，、;；]+/).filter(Boolean)
const tags = computed(() => [...new Set(split(value.value))])
const visible = computed(() => (props.compact ? tags.value.slice(0, 2) : tags.value))
function commit() {
  if (!pending.value) return
  value.value = [...new Set([...tags.value, ...split(pending.value)])].join(' ')
  pending.value = ''
}
function remove(tag: string) {
  value.value = tags.value.filter((t) => t !== tag).join(' ')
  input.value?.focus()
}
function onKey(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) return
  if (['Enter', ' ', ',', '，', '、', ';', '；'].includes(e.key)) {
    e.preventDefault()
    commit()
  } else if (e.key === 'Backspace' && !pending.value && tags.value.length) {
    e.preventDefault()
    remove(tags.value[tags.value.length - 1])
  }
}
function paste(e: ClipboardEvent) {
  const text = e.clipboardData?.getData('text/plain')
  const el = input.value
  if (!el || !text || split(text).length < 2) return
  e.preventDefault()
  pending.value = el.value.slice(0, el.selectionStart ?? 0) + text + el.value.slice(el.selectionEnd ?? 0)
  commit()
}
</script>
<template>
  <label v-if="editable" :for="id">标签</label>
  <span
    v-if="editable || tags.length"
    :class="['resource-tags', { editable, compact }]"
    @click.self="input?.focus()"
  >
    <span class="tag-pill" v-for="tag in visible" :key="tag" :title="tag">
      <span class="truncate">{{ tag }}</span>
      <button v-if="editable" type="button" :aria-label="'移除标签 ' + tag" @click="remove(tag)">
        <X :size="14" />
      </button>
    </span>
    <span v-if="visible.length < tags.length" class="more" :title="tags.slice(visible.length).join('、')"
      >+{{ tags.length - visible.length }}</span
    >
    <input
      v-if="editable"
      :id="id"
      ref="input"
      v-model="pending"
      autocomplete="off"
      :placeholder="tags.length ? '继续添加' : '输入标签，按回车或空格添加'"
      @keydown="onKey"
      @blur="commit"
      @paste="paste"
    />
  </span>
</template>
<style scoped>
.resource-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.tag-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  min-width: 0;
  padding: 4px 10px;
  border-radius: var(--radius-option);
  background: var(--selected);
  color: var(--accent);
  font-size: 14px;
  line-height: 20px;
}
.tag-pill button {
  color: inherit;
  width: 20px;
  height: 20px;
  border-radius: var(--radius-small);
}
.tag-pill button:hover {
  background: color-mix(in srgb, currentColor 16%, transparent);
}
.compact {
  flex-wrap: nowrap;
  gap: 6px;
  margin-top: 8px;
}
.compact .tag-pill {
  font-size: 13px;
  padding: 2px 8px;
  border-radius: var(--radius-small);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}
.more {
  font-size: 13px;
  color: var(--muted);
}
.editable {
  padding: 7px 10px;
  border-radius: var(--radius-button);
  background: var(--side);
  border: 1px solid var(--edge);
  cursor: text;
}
.editable:focus-within {
  border-color: var(--accent);
}
.editable .tag-pill {
  padding-right: 5px;
}
.resource-tags.editable input {
  flex: 1 0 100px;
  border: 0;
  height: 28px;
  padding: 0 2px;
  font-size: 15px;
}
</style>
