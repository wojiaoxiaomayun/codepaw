<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { Schema, type Node as DocNode } from 'prosemirror-model'
import { EditorState, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { history, undo, redo } from 'prosemirror-history'
import 'prosemirror-view/style/prosemirror.css'
import { AtSign, Eye, Maximize2, Minimize2, Pencil } from 'lucide-vue-next'
import InfoHint from './InfoHint.vue'
import { partName, type Role, type RolePart } from './roles'
import { createMarkdown, followMarkdownLink } from './markdown'
import { byId, folderPath } from './resources'

const props = defineProps<{ role: Role }>()
const emit = defineEmits<{ locate: [part: RolePart]; pick: [] }>()
const area = ref<HTMLElement>(),
  menu = ref<HTMLElement>()
const reading = ref(false),
  large = ref(false),
  cursor = ref(0)
const mention = ref<{ start: number; end: number; query: string }>()
const markdown = createMarkdown(true)
markdown.disable('image')
const rendered = computed(() =>
  markdown.render(props.role.description.map((p) => partName(props.role, p)).join('')),
)
const choices = computed(() => {
  const entries: { part?: RolePart; name: string; hint: string }[] = []
  for (const g of props.role.groups) entries.push({ part: { groupId: g.id }, name: g.name, hint: '分组' })
  for (const g of props.role.groups)
    for (const id of g.members) {
      const r = byId(id)
      if (r)
        entries.push({
          part: { resourceId: id },
          name: r.name,
          hint: [g.name, folderPath(r.parent)].filter(Boolean).join(' · '),
        })
    }
  const q = mention.value?.query.toLowerCase() || ''
  return [
    ...entries.filter((c) => c.name.toLowerCase().includes(q)),
    { name: '从资源库添加', hint: '', part: undefined },
  ]
})
const schema = new Schema({
  nodes: {
    doc: { content: 'inline*', whitespace: 'pre', marks: '' },
    text: { group: 'inline' },
    mention: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: false,
      attrs: { part: {} },
      leafText: (n) => '@' + partName(props.role, n.attrs.part),
      toDOM: (n) => ['span', '@' + partName(props.role, n.attrs.part)],
    },
  },
})
let editor: EditorView
let synced = ''
function state() {
  synced = JSON.stringify(props.role.description)
  const nodes = props.role.description.map((p) =>
    p.text ? schema.text(p.text) : schema.node('mention', { part: p }),
  )
  return EditorState.create({ doc: schema.node('doc', null, nodes), plugins: [history()] })
}
function sync(doc: DocNode) {
  const out: RolePart[] = []
  doc.forEach((n) => out.push(n.isText ? { text: n.text } : n.attrs.part))
  synced = JSON.stringify(out)
  props.role.description = out
}
function chip(node: DocNode) {
  const dom = document.createElement('button')
  dom.className = 'role-token'
  dom.type = 'button'
  dom.contentEditable = 'false'
  const stop = watchEffect(() => (dom.textContent = '@' + partName(props.role, node.attrs.part)))
  dom.onclick = () => {
    large.value = false
    emit('locate', node.attrs.part)
  }
  return { dom, destroy: stop, stopEvent: () => true }
}
function dismiss() {
  mention.value = undefined
  if (menu.value?.matches(':popover-open')) menu.value.hidePopover()
}
function place() {
  const panel = menu.value
  if (!panel || !mention.value || !editor.hasFocus()) return
  if (!panel.matches(':popover-open')) panel.showPopover()
  const box = editor.coordsAtPos(editor.state.selection.from)
  const above = box.top - 16,
    below = innerHeight - box.bottom - 16
  const up = below < 220 && above > below
  panel.style.maxHeight = Math.max(0, Math.min(260, up ? above : below)) + 'px'
  panel.style.left = Math.max(10, Math.min(box.left, innerWidth - panel.offsetWidth - 10)) + 'px'
  panel.style.top = (up ? box.top - panel.offsetHeight - 6 : box.bottom + 6) + 'px'
}
function inspect() {
  const {
    selection: { from, empty },
    doc,
  } = editor.state
  const before = doc.textBetween(0, from, '', ' ')
  const match = /(?:^|[^\w.+%-])@([^\s@]{0,60})$/u.exec(before)
  if (!empty || !match || (before.match(/`/g)?.length || 0) % 2) return dismiss()
  const query = match[1]
  mention.value = { start: from - query.length - 1, end: from, query }
  cursor.value = 0
  nextTick(place)
}
let pending: typeof mention.value
function insert(part: RolePart, range = mention.value) {
  const { from, to } = editor.state.selection
  const start = range?.start ?? from
  const tr = editor.state.tr.replaceWith(start, range?.end ?? to, schema.node('mention', { part }))
  editor.dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 1)).scrollIntoView())
  dismiss()
  editor.focus()
}
function select(i: number) {
  const c = choices.value[i]
  if (c?.part) insert(c.part)
  else {
    pending = mention.value
    large.value = false
    dismiss()
    emit('pick')
  }
}
function keys(v: EditorView, e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) return false
  if (mention.value) {
    if (e.key === 'Escape') {
      dismiss()
      return true
    }
    if (e.key === 'Enter') {
      select(cursor.value)
      return true
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const count = choices.value.length
      cursor.value = (cursor.value + (e.key === 'ArrowUp' ? -1 : 1) + count) % count
      nextTick(() => menu.value?.children[cursor.value]?.scrollIntoView({ block: 'nearest' }))
      return true
    }
  }
  if (e.key === 'Escape' && large.value) {
    large.value = false
    return true
  }
  if (e.key === 'Enter') {
    v.dispatch(v.state.tr.insertText('\n').scrollIntoView())
    return true
  }
  if ((e.ctrlKey || e.metaKey) && ['y', 'z'].includes(e.key.toLowerCase())) {
    return (e.shiftKey || e.key.toLowerCase() === 'y' ? redo : undo)(v.state, v.dispatch)
  }
  return false
}
function showChoices() {
  reading.value = false
  editor.focus()
  const { from, to } = editor.state.selection
  cursor.value = 0
  mention.value = { start: from, end: to, query: '' }
  nextTick(place)
}
onMounted(() => {
  editor = new EditorView(area.value!, {
    state: state(),
    nodeViews: { mention: chip },
    attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': '角色描述' },
    dispatchTransaction(tr) {
      editor.updateState(editor.state.apply(tr))
      if (tr.docChanged) {
        pending = undefined
        sync(editor.state.doc)
        if (!tr.getMeta('paste')) inspect()
        else dismiss()
      } else if (tr.selectionSet) dismiss()
    },
    handleKeyDown: keys,
    handleDOMEvents: {
      blur() {
        dismiss()
      },
      paste(v, e) {
        e.preventDefault()
        const text = e.clipboardData?.getData('text/plain')
        if (text) v.dispatch(v.state.tr.insertText(text).setMeta('paste', true).scrollIntoView())
        return true
      },
      drop: () => true,
    },
  })
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place, true)
})
watch(
  () => props.role.description,
  (parts) => {
    if (JSON.stringify(parts) !== synced) {
      pending = undefined
      dismiss()
      editor.updateState(state())
    }
  },
)
onBeforeUnmount(() => {
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', place, true)
  editor.destroy()
})
defineExpose({
  focus: () => {
    reading.value = false
    nextTick(() => editor.focus())
  },
  add(id?: string) {
    if (id) insert({ resourceId: id }, pending)
    pending = undefined
    editor.focus()
  },
})
</script>
<template>
  <div class="role-description" :class="{ large }" @keydown.esc="large = false">
    <div class="row">
      <strong>角色描述</strong
      ><InfoHint
        label="角色描述"
        text="用 Markdown 说明角色的工作方式。输入 @ 引用分组或成员，改名后标签会同步更新。"
      />
      <button v-if="!reading" class="icon ml" title="插入引用" @click="showChoices"><AtSign /></button>
      <button
        :class="['icon', { ml: reading }]"
        :title="reading ? '编辑描述' : '预览描述'"
        @click="reading = !reading"
      >
        <Pencil v-if="reading" /><Eye v-else />
      </button>
      <button class="icon" :title="large ? '缩小编辑器' : '放大编辑器'" @click="large = !large">
        <Minimize2 v-if="large" /><Maximize2 v-else />
      </button>
    </div>
    <div
      ref="area"
      v-show="!reading"
      class="role-prose scroll"
      :class="{ empty: !role.description.length }"
    />
    <div
      v-if="reading"
      class="role-prose markdown scroll"
      v-html="rendered"
      @mousedown.left="followMarkdownLink"
      @click="followMarkdownLink"
      @keydown.enter="followMarkdownLink"
    />
    <div ref="menu" popover="manual" role="listbox" aria-label="引用分组或成员" class="role-mentions scroll">
      <button
        v-for="(c, i) in choices"
        :key="i"
        role="option"
        :aria-selected="i === cursor"
        :class="{ picked: cursor === i }"
        @mousedown.prevent
        @click="select(i)"
      >
        <span class="truncate">{{ c.name }}</span><small class="ml truncate">{{ c.hint }}</small>
      </button>
    </div>
  </div>
</template>
<style scoped>
.role-description {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.role-description.large {
  position: fixed;
  inset: 6vh 6vw;
  z-index: 10;
  padding: 20px;
  grid-template-rows: auto minmax(0, 1fr);
  background: var(--surface);
  box-shadow: 0 0 0 100vmax #08071788;
  border-radius: var(--radius-editor);
}
.role-prose {
  position: relative;
  line-height: 1.8;
  font-size: var(--type-reading);
  overflow-wrap: anywhere;
  background: var(--side);
  border: 1px solid var(--edge);
  border-radius: var(--radius-field);
  max-height: 38vh;
  user-select: text;
  cursor: text;
}
.role-prose:focus-within {
  border-color: var(--accent);
}
.role-prose.markdown,
.role-prose :deep(.ProseMirror) {
  padding: 13px;
  min-height: 145px;
  outline: none;
}
.role-prose.empty:before {
  content: '输入角色描述，使用 @ 引用分组或成员';
  position: absolute;
  inset: 13px;
  color: var(--muted);
  pointer-events: none;
}
.large .role-prose {
  max-height: none;
}
.large :deep(.ProseMirror) {
  min-height: 100%;
}
.role-prose :deep(.role-token) {
  display: inline-flex;
  max-width: 100%;
  white-space: normal;
  color: var(--accent);
  background: var(--selected);
  padding: 0 5px;
  margin: 0 2px;
  border-radius: var(--radius-chip);
  font: inherit;
  vertical-align: baseline;
}
.role-mentions {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 6px;
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius-menu);
  box-shadow: var(--shadow);
  width: min(320px, calc(100vw - 20px));
  color: var(--text);
}
.role-mentions:popover-open {
  display: grid;
  gap: 5px;
}
.role-mentions button {
  justify-content: flex-start;
  min-width: 0;
  padding: 8px;
}
.role-mentions small {
  max-width: 48%;
}
</style>
