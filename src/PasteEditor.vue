<script setup lang="ts">
import { computed, Fragment, h, nextTick, onBeforeUnmount, onMounted, ref, render, watch } from 'vue'
import { Schema, type Node as DocNode } from 'prosemirror-model'
import { EditorState, Plugin, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { closeHistory, history, redo, undo } from 'prosemirror-history'
import 'prosemirror-view/style/prosemirror.css'
import { Eye, X } from 'lucide-vue-next'
import type { Draft } from './draft'
import { pasteLabel, validPastes, type PasteRange } from './pastes'
import { textStats } from './textPreview'
import { isLinkUrl, mentionRef, rangeSuffix } from './fileRefs'
import UrlBlock from './UrlBlock.vue'

const props = defineProps<{
  draft: Draft
  cwd: string
  label?: string
  placeholder: string
  enlarged: boolean
}>()
const emit = defineEmits<{
  keyAction: [event: KeyboardEvent]
  paste: [event: ClipboardEvent]
  inspect: []
  blur: [event: FocusEvent]
}>()
const mount = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const editing = ref<{ kind: 'paste' | 'url'; text: string; getPos: () => number | undefined }>()
const editingUrl = computed(() => editing.value?.kind === 'url')
const editTitle = computed(() => (editingUrl.value ? '编辑链接' : '编辑粘贴文本'))
const replacement = computed(() => {
  const text = editing.value?.text ?? ''
  return editingUrl.value ? text.trim() : text
})
const invalidUrl = computed(() => editingUrl.value && !!replacement.value && !isLinkUrl(replacement.value))
let view: EditorView
let synced = ''

// A single plain-text field with atomic pasted spans and references. The visible labels never
// participate in clipboard text, undo history or the message sent to Codex.
const schema = new Schema({
  nodes: {
    doc: { content: 'inline*', whitespace: 'pre', marks: '' },
    text: { group: 'inline' },
    paste: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: false,
      attrs: { text: {}, kind: {} },
      leafText: (node) => node.attrs.text,
      toDOM: (node) => ['span', node.attrs.text],
    },
  },
})

function inlineNodes(text: string, mentions?: PasteRange[], pastes?: PasteRange[]) {
  const nodes: DocNode[] = []
  let pos = 0
  const blocks = [
    ...validPastes(text, pastes).map((range) => ({ ...range, kind: 'paste' })),
    ...validPastes(text, mentions).map(({ from, to }) => ({
      from,
      to,
      kind: isLinkUrl(text.slice(from, to)) ? 'url' : 'file',
    })),
  ].sort((a, b) => a.from - b.from)
  for (const { from, to, kind } of blocks) {
    if (from < pos) continue
    if (pos < from) nodes.push(schema.text(text.slice(pos, from)))
    nodes.push(schema.node('paste', { text: text.slice(from, to), kind }))
    pos = to
  }
  if (pos < text.length) nodes.push(schema.text(text.slice(pos)))
  return nodes
}

// History is plain text. Keep a separately pasted URL or newly typed word
// from becoming part of the preceding address when the message is reloaded.
const separateLinks = new Plugin({
  appendTransaction(transactions, _, state) {
    if (!transactions.some((tr) => tr.docChanged)) return
    const tr = state.tr
    let previous: DocNode | undefined
    state.doc.forEach((node, pos) => {
      const afterLink = previous?.attrs.kind === 'url' && (!node.isText || /^[\p{L}\p{N}_]/u.test(node.text!))
      const beforeLink = node.attrs.kind === 'url' && /[a-z0-9_@./+-]$/i.test(previous?.text ?? '')
      if (afterLink || beforeLink) tr.insertText(' ', tr.mapping.map(pos))
      previous = node
    })
    if (tr.docChanged) return tr
  },
})

function state() {
  synced = props.draft.text
  const nodes = inlineNodes(synced, props.draft.mentions, props.draft.pastes)
  return EditorState.create({ doc: schema.node('doc', null, nodes), plugins: [history(), separateLinks] })
}

function sync(doc: DocNode) {
  const ranges: PasteRange[] = []
  const mentions: PasteRange[] = []
  let text = ''
  doc.forEach((node) => {
    if (node.isText) text += node.text
    else {
      const from = text.length
      text += node.attrs.text
      const target = node.attrs.kind === 'paste' ? ranges : mentions
      target.push({ from, to: text.length })
    }
  })
  synced = text
  props.draft.text = text
  props.draft.pastes = ranges
  props.draft.mentions = mentions
}

function selection() {
  const { from: start, to: end } = view.state.selection
  const left = view.state.doc.textBetween(Math.max(0, start - 513), start, '', ' ')
  return { start, end, left }
}
const filePositions = new WeakMap<HTMLElement, () => number | undefined>()
function filePosition(anchor: HTMLElement) {
  return filePositions.get(anchor)?.()
}
function replace(start: number, end: number, text: string, kind?: 'paste' | 'file' | 'url' | PasteRange[]) {
  const tr = closeHistory(view.state.tr)
  let caret = start + text.length
  if (Array.isArray(kind)) {
    // Insert mixed prose and all its links in one undoable transaction.
    tr.replaceWith(start, end, inlineNodes(text, kind))
    caret = tr.mapping.map(end)
  } else if (kind && text) {
    const file = kind === 'file'
    tr.replaceWith(start, end, schema.node('paste', { text, kind }))
    caret = start + 1
    if (file && start === end && start && /\S/.test(view.state.doc.textBetween(start - 1, start))) {
      tr.insertText(' ', start)
      caret++
    }
    if (file) {
      if (!view.state.doc.resolve(end).nodeAfter?.text?.startsWith(' ')) tr.insertText(' ', caret)
      caret++
    }
  } else tr.insertText(text, start, end)
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView())
  if (kind) view.dispatch(closeHistory(view.state.tr))
  view.focus()
}
// Keep atomic paste and reference nodes intact. One transaction makes the entire
// confirmed rewrite undoable in a single step.
function replaceParts(parts: string[]) {
  const { doc } = view.state
  const spans: { from: number; to: number }[] = []
  let from = 0
  doc.forEach((node, pos) => {
    if (node.isText) return
    spans.push({ from, to: pos })
    from = pos + node.nodeSize
  })
  spans.push({ from, to: doc.content.size })
  if (spans.length !== parts.length) return
  const tr = closeHistory(view.state.tr)
  for (let i = spans.length - 1; i >= 0; i--) {
    tr.insertText(parts[i], spans[i].from, spans[i].to)
  }
  view.dispatch(tr.setSelection(TextSelection.atEnd(tr.doc)).scrollIntoView())
}
defineExpose({ focus: () => view.focus(), focused: () => view.hasFocus(), selection, replace, replaceParts, filePosition })

function chip(node: DocNode, _view: EditorView, getPos: () => number | undefined) {
  const dom = document.createElement('span')
  dom.contentEditable = 'false'
  const removeBlock = () => {
    const pos = getPos()
    if (pos !== undefined) replace(pos, pos + 1, '')
  }
  const editBlock = async () => {
    editing.value = { kind: node.attrs.kind, text: node.attrs.text, getPos }
    await nextTick()
    dialog.value?.showModal()
    const field = dialog.value?.querySelector('textarea')
    if (!field) return
    field.setSelectionRange(0, editingUrl.value ? field.value.length : 0)
    field.scrollTop = 0
  }
  if (node.attrs.kind === 'url') {
    render(h(UrlBlock, { url: node.attrs.text, editable: true, onEdit: editBlock, onRemove: removeBlock }), dom)
    return { dom, stopEvent: () => true, destroy: () => render(null, dom) }
  }
  const file = node.attrs.kind === 'file'
  dom.className = file ? 'paste-block file-block' : 'paste-block'
  const edit = document.createElement('button')
  edit.type = 'button'
  if (file) {
    const ref = mentionRef(node.attrs.text)
    const { path } = ref
    const suffix = rangeSuffix(ref)
    filePositions.set(edit, getPos)
    render(
      h(Fragment, [
        h('span', { class: 'truncate' }, path.split('/').pop() || path),
        suffix && h('span', { class: 'file-location' }, suffix),
        h(Eye, { size: 14 }),
      ]),
      edit,
    )
    edit.dataset.source = path
    if (suffix) {
      edit.dataset.line = String(ref.line)
      if (ref.column) edit.dataset.column = String(ref.column)
      if (ref.end) edit.dataset.end = String(ref.end)
      if (ref.endColumn) edit.dataset.endColumn = String(ref.endColumn)
    }
    edit.className = 'source-link'
    edit.setAttribute('aria-label', '预览文件 ' + path + suffix)
  } else {
    edit.textContent = pasteLabel(node.attrs.text)
    edit.title = '查看和编辑粘贴文本'
    edit.onclick = editBlock
  }
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.textContent = '×'
  remove.title = file ? '移除文件引用' : '移除粘贴文本'
  remove.setAttribute('aria-label', remove.title)
  remove.onclick = removeBlock
  dom.append(edit, remove)
  return {
    dom,
    stopEvent: () => true,
    destroy: () => {
      if (file) render(null, edit)
    },
  }
}
function closeEditor() {
  // A queued close event may arrive after another link has already opened.
  if (!dialog.value?.open) editing.value = undefined
}
function save() {
  const current = editing.value
  if (!current || invalidUrl.value) return
  const pos = current.getPos()
  const text = replacement.value
  dialog.value?.close()
  if (pos === undefined) return
  const block = view.state.doc.nodeAt(pos)
  if (block?.attrs.kind !== current.kind) return
  if (block.attrs.text === text) view.focus()
  else replace(pos, pos + 1, text, current.kind)
}
function editEnter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || (!editingUrl.value && !event.ctrlKey)) return
  event.preventDefault()
  save()
}

function keyDown(editor: EditorView, event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return false
  emit('keyAction', event)
  if (event.defaultPrevented) return true
  const { from, to, $from } = editor.state.selection
  if (event.key === 'Enter' && event.shiftKey) {
    replace(from, to, '\n')
    return true
  }
  if (event.ctrlKey || event.metaKey) {
    const key = event.key.toLowerCase()
    // A native select-all updates the DOM before ProseMirror receives
    // selectionchange. Keep an immediate copy in sync with the visible range.
    if (key === 'a' && !event.shiftKey && !event.altKey) {
      const { doc, tr } = editor.state
      editor.dispatch(tr.setSelection(TextSelection.create(doc, 0, doc.content.size)))
      return true
    }
    if (key === 'z' || key === 'y') {
      const run = event.shiftKey || key === 'y' ? redo : undo
      run(editor.state, editor.dispatch)
      return true
    }
  }
  if (from === to && event.key === 'Backspace' && $from.nodeBefore?.type === schema.nodes.paste) {
    replace(from - 1, from, '')
    return true
  }
  if (from === to && event.key === 'Delete' && $from.nodeAfter?.type === schema.nodes.paste) {
    replace(from, from + 1, '')
    return true
  }
  return false
}

onMounted(() => {
  view = new EditorView(mount.value!, {
    state: state(),
    nodeViews: { paste: chip },
    attributes: () => ({
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': props.label || props.placeholder,
    }),
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr))
      if (tr.docChanged) sync(view.state.doc)
      if (tr.docChanged || tr.selectionSet) emit('inspect')
    },
    handleKeyDown: keyDown,
    handleDOMEvents: {
      blur(_, event) {
        emit('blur', event)
      },
      drop(_, event) {
        // File drops are handled by the surrounding composer.
        return !!event.dataTransfer?.files.length
      },
      paste(_, event) {
        emit('paste', event)
        if (event.defaultPrevented) return true
        const text = event.clipboardData?.getData('text/plain')
        event.preventDefault()
        if (!text) return true
        const { start, end } = selection()
        replace(start, end, text)
        return true
      },
    },
  })
})
watch([() => props.draft, () => props.draft.text], ([draft], [previous]) => {
  if (draft !== previous || draft.text !== synced) {
    dialog.value?.close()
    view.updateState(state())
  }
})
onBeforeUnmount(() => view.destroy())
</script>

<template>
  <div
    class="paste-editor"
    :data-source-root="cwd"
    :class="{ enlarged }"
    ref="mount"
    :data-placeholder="draft.text ? '' : placeholder"
  />
  <dialog
    v-if="editing"
    class="paste-dialog modal"
    :class="{ 'url-editor': editingUrl }"
    :aria-label="editTitle"
    ref="dialog"
    @keydown.stop
    @drop.stop.prevent
    @close="closeEditor"
  >
    <header class="row">
      <strong>{{ editTitle }}</strong>
      <button type="button" class="icon ml" title="关闭" @click="dialog?.close()"><X /></button>
    </header>
    <textarea
      v-model="editing.text"
      :aria-label="editingUrl ? '链接地址' : '粘贴文本内容'"
      :aria-invalid="invalidUrl"
      spellcheck="false"
      autofocus
      @keydown.enter="editEnter"
    />
    <div v-if="invalidUrl" class="error" role="alert">请输入有效的 HTTP、HTTPS 或 Codex 会话链接。</div>
    <footer class="row">
      <span v-if="!editingUrl" class="truncate">{{ textStats(editing.text).label }}</span>
      <button type="button" class="secondary ml" @click="dialog?.close()">取消</button>
      <button type="button" class="primary" :disabled="invalidUrl" @click="save">
        {{ replacement ? '保存' : '移除' }}
      </button>
    </footer>
  </dialog>
</template>

<style>
.paste-editor {
  position: relative;
  min-width: 0;
  font-size: var(--draft-size, var(--type-item));
  line-height: 1.65;
}
.paste-editor::before {
  content: attr(data-placeholder);
  position: absolute;
  padding: 0 4px;
  pointer-events: none;
  color: var(--dim);
}
.paste-editor .ProseMirror {
  outline: none;
  overflow: auto;
  overflow-wrap: anywhere;
  scrollbar-width: thin;
  padding: 0 4px;
  min-height: max(26px, 1lh * var(--composer-rows, 1));
  max-height: 100px;
}
.entry .paste-editor .ProseMirror {
  min-height: 65px;
  max-height: 160px;
}
.edit-message .paste-editor .ProseMirror {
  min-height: 105px;
  max-height: 40vh;
}
.paste-editor.enlarged .ProseMirror {
  height: min(340px, 40vh, 44cqh);
  max-height: none;
}
.paste-block {
  display: inline-flex;
  gap: var(--item-gap);
  max-width: calc(100% - 6px);
  align-items: center;
  vertical-align: middle;
  background: var(--highlight);
  color: var(--normal);
  border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--edge));
  border-radius: var(--radius-trigger);
  margin: 2px 3px;
  white-space: nowrap;
}
.paste-block button:first-child {
  padding: 2px 5px 2px 9px;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.file-location {
  flex: none;
  margin-left: -5px;
  font-variant-numeric: tabular-nums;
}
.paste-block button:last-child {
  width: 22px;
  height: 22px;
  margin-right: 2px;
  color: var(--muted);
  font-size: 17px;
}
.paste-dialog {
  width: min(720px, 94vw);
}
.paste-dialog header {
  margin-bottom: 12px;
}
.paste-dialog.modal textarea {
  field-sizing: fixed;
  font:
    13px/1.65 Consolas,
    'Microsoft YaHei UI',
    monospace;
  height: min(52vh, 510px);
  max-height: 52vh;
  padding: 12px;
  border-radius: var(--radius-field);
  background: var(--code);
  border: 1px solid var(--edge);
}
.paste-dialog footer {
  margin-top: 14px;
  color: var(--muted);
  font-size: 12px;
}
.paste-dialog.url-editor {
  width: min(560px, 94vw);
}
.paste-dialog.url-editor textarea {
  field-sizing: content;
  min-height: 3lh;
  max-height: 38vh;
  height: auto;
  overflow-wrap: anywhere;
}
.paste-dialog textarea:focus {
  border-color: var(--accent);
}
.paste-dialog textarea[aria-invalid='true'] {
  border-color: var(--red);
}
.paste-dialog .error {
  margin-top: 8px;
  font-size: var(--type-label);
}
.paste-dialog.url-editor footer {
  gap: 8px;
  height: auto;
  padding: 0;
  border: 0;
}
</style>
