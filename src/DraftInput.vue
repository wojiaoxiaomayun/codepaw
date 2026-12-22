<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch, type Component } from 'vue'
import {
  AtSign,
  Brain,
  CornerDownLeft,
  Cpu,
  FileCode2,
  FileDiff,
  FileSearch,
  FileText,
  Folder,
  FolderPlus,
  History,
  ImagePlus,
  ListChecks,
  LoaderCircle,
  MessageSquare,
  Paperclip,
  Plus,
  Shield,
  Slash,
  Sparkles,
  X,
} from 'lucide-vue-next'
import {
  chooseFolder,
  listThreads,
  message,
  nameOf,
  navigate,
  projects,
  request,
  selectedGroup,
  shortTime,
  titleOf,
  toast,
  type Session,
  type Thread,
} from './board'
import { attach, fileTypes, preview, reading, type Draft } from './draft'
import { attachThread, threadChoices } from './threadReferences'

const props = defineProps<{
  draft: Draft
  cwd: string
  session?: Session
  label?: string
  hint?: string
  editing?: boolean
}>()
const emit = defineEmits<{ submit: []; steer: []; new: []; project: [path: string]; diff: [] }>()
const area = ref<HTMLTextAreaElement>(),
  picker = ref<HTMLInputElement>(),
  menu = ref<HTMLDivElement>(),
  root = ref<HTMLDivElement>()
const dragging = ref(false),
  cursor = ref(0),
  busy = ref(false),
  problem = ref('')
const id = useId()
const placeholder = computed(
  () =>
    props.hint ||
    (props.session?.active
      ? '补充要求，Ctrl+Enter 立即引导，Enter 排队…'
      : (props.session ? (props.session.threadId ? '继续对话' : '输入任务') : '描述你想让 Codex 完成的任务') +
        '，@ 引用文件或会话，/ 查看命令'),
)
function addFiles(files?: FileList | null) {
  if (!files?.length) return
  close()
  attach(props.draft, files, toast)
  area.value?.focus()
}
defineExpose({ addFiles, focus: () => area.value?.focus({ preventScroll: true }) })
function picked() {
  if (!picker.value) return
  addFiles(picker.value.files)
  picker.value.value = ''
}
function remove(i: number) {
  props.draft.files.splice(i, 1)
  area.value?.focus()
}
function paste(e: ClipboardEvent) {
  if (e.clipboardData?.files.length) {
    e.preventDefault()
    addFiles(e.clipboardData.files)
  }
}
function drop(e: DragEvent) {
  dragging.value = false
  // A session's pane already handles drops over its entire surface.
  if (!props.session || props.editing) addFiles(e.dataTransfer?.files)
}

type Match = { kind: 'file' | 'command' | 'skill'; start: number; end: number; query: string }
type Row = { label: string; note: string; icon: Component; run: () => void; title?: string; thread?: boolean }
type Skill = { name: string; path: string; enabled: boolean; description: string; shortDescription?: string }
type Result = { path: string; match_type: string }
const match = ref<Match>()
const files = ref<Result[]>([]),
  skills = ref<Skill[]>([])
const filters = ['全部', '文件', '会话'] as const
const filter = ref<(typeof filters)[number]>('全部')
const threads = ref<Thread[]>([])
const threadBusy = ref(false)
const threadError = ref('')
const needsProject = computed(() => match.value && match.value.kind !== 'command' && !props.cwd)
const heading = computed(() =>
  needsProject.value
    ? '先选择项目'
    : match.value?.kind === 'command'
      ? '快捷命令'
      : (match.value?.kind === 'skill' ? '可用技能' : '项目文件') + ' · ' + nameOf(props.cwd),
)

function inspect() {
  const el = area.value
  if (!el || document.activeElement !== el || el.selectionStart !== el.selectionEnd) return close()
  const end = el.selectionStart,
    left = el.value.slice(0, end)
  const file =
    filter.value === '会话'
      ? left.match(/(?:^|[^a-zA-Z0-9_.+@-])(@[^\n@"]*)$/u)
      : left.match(/(?:^|[^a-zA-Z0-9_.+@-])(@[^\s@"]*)$/u)
  const command = left.match(/(?:^|\s)(\/skills[ \t][^\s]*|\/[\w\p{L}-]*|\$[\w.-]*)$/u)
  const token = file?.[1] || command?.[1]
  if (!token) return close()
  const skill = token[0] === '$' || /^\/skills\s/.test(token)
  match.value = {
    kind: file ? 'file' : skill ? 'skill' : 'command',
    start: end - token.length,
    end,
    query: token.slice(skill && token[0] === '/' ? 8 : 1),
  }
}
function close() {
  match.value = undefined
  filter.value = '全部'
}
function replace(text: string, again = false) {
  const el = area.value
  if (!el) return
  const m = match.value
  const start = m?.start ?? el.selectionStart,
    end = m?.end ?? el.selectionEnd
  const before = el.value.slice(0, start)
  const value = before + text + el.value.slice(end)
  const caret = start + text.length
  close()
  props.draft.text = value
  el.value = value
  el.focus({ preventScroll: true })
  el.setSelectionRange(caret, caret)
  if (again) inspect()
}
function insert(token: string) {
  const el = area.value
  if (!el) return
  const prefix = el.value.slice(0, match.value?.start ?? el.selectionStart)
  replace((prefix && !/\s$/.test(prefix) ? ' ' : '') + token, true)
}
function option(kind: string) {
  replace('')
  root.value?.querySelector<HTMLButtonElement>('.choice-trigger.' + kind)?.click()
}
function commands() {
  const items: Row[] = []
  const command = (label: string, note: string, icon: Component, run: () => void) =>
    items.push({ label: '/' + label, note, icon, run })
  if (!props.editing && !props.session?.active) {
    command('model', '选择模型', Cpu, () => option('model'))
    if (root.value?.querySelector('.choice-trigger.effort'))
      command('effort', '调整推理强度', Brain, () => option('effort'))
    command('permissions', '调整访问权限', Shield, () => option('access'))
  }
  command('skills', '搜索并添加 Codex 技能', Sparkles, () => insert('/skills '))
  command('mention', '引用文件、目录或会话', AtSign, () => insert('@'))
  command('attach', '添加图片或文本文件', ImagePlus, () => {
    replace('')
    picker.value?.click()
  })
  if (!props.editing && props.session?.diff)
    command('diff', '查看本轮变更', FileDiff, () => {
      replace('')
      emit('diff')
    })
  command('plan', '填入计划提示词，可编辑后发送', ListChecks, () =>
    replace('请先分析需求并列出实施计划，等我确认后再修改文件。\n'),
  )
  command('review', '填入代码审查提示词，可编辑后发送', FileSearch, () =>
    replace('请审查当前项目未提交的更改，按严重程度列出问题和对应文件行号。请勿修改文件。\n'),
  )
  if (props.editing) return items
  command('new', '新建会话', Plus, () => {
    replace('')
    emit('new')
  })
  command('resume', '打开历史会话', History, () => {
    replace('')
    navigate('history', { project: props.cwd })
  })
  return items
}
const fileRows = computed<Row[]>(() => {
  const m = match.value
  if (!m) return []
  const q = m.query.toLowerCase()
  if (needsProject.value) {
    const paths = selectedGroup.value?.paths || projects.value
    return [
      ...paths.map((path) => ({
        label: nameOf(path),
        note: path,
        icon: Folder,
        run: () => emit('project', path),
      })),
      {
        label: '选择本地文件夹',
        note: '添加项目',
        icon: FolderPlus,
        run: async () => {
          const path = await chooseFolder()
          if (path) {
            emit('project', path)
            area.value?.focus()
            inspect()
          }
        },
      },
    ]
  }
  if (m.kind === 'command')
    return commands().filter((row) => (row.label + ' ' + row.note).toLowerCase().includes(q))
  if (m.kind === 'skill')
    return skills.value
      .filter((s) => s.enabled && (s.name + ' ' + s.description).toLowerCase().includes(q))
      .map((s) => ({
        label: s.name,
        note: s.shortDescription || s.description,
        icon: Sparkles,
        title: s.description + '\n' + s.path,
        run: () => {
          replace('')
          if (!props.draft.files.some((f) => f.kind === 'skill' && f.data === s.path))
            props.draft.files.push({ kind: 'skill', name: s.name, data: s.path, size: 0, cwd: props.cwd })
        },
      }))
  return files.value.map((f) => {
    const path = f.path.replaceAll('\\', '/'),
      dir = f.match_type === 'directory',
      name = nameOf(path)
    return {
      label: name + (dir ? '/' : ''),
      note: path.slice(0, -name.length),
      title: path,
      icon: dir ? Folder : FileCode2,
      run: () => {
        const p = path + (dir ? '/' : '')
        replace('@' + (/[\s"]/.test(p) ? JSON.stringify(p) : p) + ' ')
      },
    }
  })
})

const sessionRows = computed<Row[]>(() => {
  const m = match.value
  if (m?.kind !== 'file' || filter.value === '文件') return []
  const query = m.query.trim().toLowerCase()
  return threadChoices(threads.value, query, props.cwd, props.session?.threadId).map((t) => {
    const title = titleOf(t)
    const status = t.active ? '运行中' : t.opened ? '已打开' : t.updatedAt ? shortTime(t.updatedAt) : ''
    return {
      label: title,
      icon: MessageSquare,
      thread: true,
      note: [nameOf(t.cwd), status].filter(Boolean).join(' · '),
      title: title + '\n' + t.cwd,
      run() {
        replace('')
        attachThread(props.draft, t)
      },
    }
  })
})
const rows = computed(() => {
  if (match.value?.kind !== 'file' || filter.value === '文件') return fileRows.value
  if (filter.value === '会话') return sessionRows.value
  const primary = fileRows.value
  const references = sessionRows.value
  if (!references.length) return primary
  if (needsProject.value && match.value.query) return [...references, ...primary]
  return [...primary.slice(0, 3), ...references.slice(0, 4), ...primary.slice(3), ...references.slice(4)]
})
const searching = computed(() => busy.value || (threadBusy.value && !rows.value.length))

watch([match, filter], ([m, scope], _, cleanup) => {
  threads.value = []
  threadError.value = ''
  threadBusy.value = false
  if (m?.kind !== 'file' || scope === '文件') return
  threadBusy.value = true
  let stale = false
  const timer = setTimeout(
    async () => {
      try {
        const page = await listThreads(m.query)
        if (!stale) threads.value = page.data
      } catch (e) {
        if (!stale) threadError.value = message(e)
      } finally {
        if (!stale) threadBusy.value = false
      }
    },
    m.query ? 130 : 0,
  )
  cleanup(() => {
    stale = true
    clearTimeout(timer)
  })
})

let cachedCwd = ''
watch([match, () => props.cwd, filter], ([m, cwd, scope], _, cleanup) => {
  cursor.value = 0
  problem.value = ''
  busy.value = false
  files.value = []
  if (m?.kind !== 'skill') cachedCwd = ''
  if (!m || !cwd || m.kind === 'command' || (m.kind === 'file' && scope === '会话')) return
  if (m.kind === 'skill' && cachedCwd === cwd) return
  busy.value = true
  let stale = false
  const timer = setTimeout(
    async () => {
      try {
        if (m.kind === 'file') {
          const result = await request<{ files: Result[] }>('fuzzyFileSearch', {
            roots: [cwd],
            query: m.query,
            cancellationToken: id,
          })
          if (!stale)
            files.value = result.files.filter(
              (f) => !/^(?:[a-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(f.path),
            )
        } else {
          const result = await request<{ data: { skills: Skill[] }[] }>('skills/list', { cwds: [cwd] })
          if (!stale) {
            skills.value = result.data.flatMap((r) => r.skills)
            cachedCwd = cwd
          }
        }
      } catch (e) {
        if (!stale) problem.value = message(e)
      } finally {
        if (!stale) busy.value = false
      }
    },
    m.kind === 'file' && m.query ? 110 : 0,
  )
  cleanup(() => {
    stale = true
    clearTimeout(timer)
  })
})
function place() {
  const el = menu.value,
    box = root.value?.getBoundingClientRect()
  if (!el || !box || !el.matches(':popover-open')) return
  const above = box.top - 16,
    below = innerHeight - box.bottom - 16
  const up = above >= below || above >= 320
  el.style.width = Math.min(425, Math.max(290, box.width), innerWidth - 24) + 'px'
  el.style.maxHeight = Math.min(330, up ? above : below) + 'px'
  el.style.left = Math.max(10, Math.min(box.left, innerWidth - el.offsetWidth - 10)) + 'px'
  el.style.top = (up ? box.top - el.offsetHeight - 6 : box.bottom + 6) + 'px'
}
function outside(e: Event) {
  if (e.target instanceof Node && !root.value?.contains(e.target)) close()
}
function cleanup() {
  window.removeEventListener('scroll', place, true)
  window.removeEventListener('resize', place)
  window.removeEventListener('pointerdown', outside, true)
}
watch(
  [match, filter, () => rows.value.length, searching, problem, threadError],
  () => {
    const el = menu.value
    if (!el) return
    if (!match.value) {
      el.hidePopover()
      cleanup()
      return
    }
    if (!el.matches(':popover-open')) {
      el.showPopover()
      window.addEventListener('scroll', place, true)
      window.addEventListener('resize', place)
      window.addEventListener('pointerdown', outside, true)
    }
    place()
    el.querySelector('.scroll')?.scrollTo(0, 0)
  },
  { flush: 'post' },
)
onBeforeUnmount(cleanup)
function keys(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229) return
  if (match.value && !e.shiftKey && ['Escape', 'ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(e.key)) {
    e.stopPropagation()
    e.preventDefault()
    if (e.key === 'Escape') return close()
    if (searching.value || !rows.value.length) return
    if (e.key === 'Enter' || e.key === 'Tab') {
      rows.value[cursor.value]?.run()
      return
    }
    const n = rows.value.length
    cursor.value = (cursor.value + (e.key === 'ArrowUp' ? -1 : 1) + n) % n
    nextTick(() => menu.value?.querySelector('.pointed')?.scrollIntoView({ block: 'nearest' }))
  } else if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    if (reading(props.draft) || e.repeat) return
    if (props.session?.active && (e.ctrlKey || e.metaKey)) emit('steer')
    else emit('submit')
  }
}
</script>
<template>
  <div
    ref="root"
    :class="[session ? 'composer' : 'entry', { receiving: dragging }]"
    @dragover.prevent="dragging = !!$event.dataTransfer?.types.includes('Files')"
    @dragleave="dragging = false"
    @drop.prevent="drop"
  >
    <input type="file" ref="picker" hidden multiple :accept="fileTypes" @change="picked" />
    <slot name="before" />
    <div v-if="draft.files.length" class="attachments row scroll">
      <div
        v-for="(file, i) in draft.files"
        :key="i"
        class="attachment row"
        :class="file.kind"
        :title="file.name"
      >
        <LoaderCircle v-if="file.kind !== 'thread' && file.data === undefined" class="spin" :size="15" />
        <button
          v-else-if="file.kind === 'image'"
          class="thumbnail"
          title="预览图片"
          @click="preview = file.data || ''"
        >
          <img :src="file.data" :alt="file.name" />
        </button>
        <template v-else-if="file.kind === 'thread'">
          <button class="thread-chip" :popovertarget="id + '-thread-' + i" :title="'预览引用 · ' + file.name">
            <MessageSquare :size="15" /><span class="truncate">{{ file.name }}</span>
          </button>
          <div popover="auto" class="thread-preview" :id="id + '-thread-' + i">
            <div class="row">
              <MessageSquare class="accent" :size="16" />
              <strong class="truncate">{{ file.name }}</strong>
              <button
                class="icon ml"
                :popovertarget="id + '-thread-' + i"
                popovertargetaction="hide"
                aria-label="关闭引用预览"
              >
                <X />
              </button>
            </div>
            <small class="truncate">{{ file.cwd }}</small>
            <code>会话 ID：{{ file.threadId }}</code>
            <p>只发送标题和 ID。Codex 可在本轮按需读取、搜索原会话的文字。</p>
          </div>
        </template>
        <template v-else>
          <Sparkles v-if="file.kind === 'skill'" :size="15" class="accent" /><FileText v-else :size="15" />
          <span class="truncate">{{ file.name }}</span>
        </template>
        <button class="icon remove" :aria-label="'移除 ' + file.name" title="移除" @click="remove(i)">
          <X />
        </button>
      </div>
    </div>
    <textarea
      ref="area"
      v-model="draft.text"
      :rows="session ? 1 : 2"
      :aria-label="label"
      :placeholder="placeholder"
      :aria-expanded="!!match"
      aria-autocomplete="list"
      :aria-controls="id"
      :aria-activedescendant="match && rows.length ? id + '-' + cursor : undefined"
      @paste="paste"
      @input="inspect"
      @click="inspect"
      @blur="close"
      @keydown="keys"
      @keyup.left="inspect"
      @keyup.right="inspect"
      @keyup.home="inspect"
      @keyup.end="inspect"
    ></textarea>
    <div :class="['row', session ? 'tools' : 'entry-tools']">
      <button
        class="icon add-file"
        title="添加图片或文本文件，也可以拖放或粘贴"
        aria-label="添加附件"
        @click="picker?.click()"
      >
        <Paperclip />
      </button>
      <button
        class="icon shortcut"
        title="引用文件或会话  @"
        aria-label="引用文件或会话"
        @click="insert('@')"
      >
        <AtSign />
      </button>
      <button class="icon shortcut" title="快捷命令  /" aria-label="快捷命令" @click="insert('/')">
        <Slash />
      </button>
      <slot />
    </div>
    <div popover="manual" ref="menu" class="suggest" @mousedown.prevent>
      <div class="row menu-heading">
        <div v-if="match?.kind === 'file'" class="mention-filters row" role="group" aria-label="引用类型">
          <button
            v-for="mode in filters"
            :key="mode"
            type="button"
            tabindex="-1"
            :aria-pressed="filter === mode"
            @click="filter = mode"
          >
            {{ mode }}
          </button>
        </div>
        <span v-else class="truncate">{{ heading }}</span>
        <span class="ml">↑ ↓ 选择　Esc 关闭</span>
      </div>
      <div
        :id="id"
        class="scroll"
        role="listbox"
        :aria-label="match?.kind === 'file' ? '引用' + filter : heading"
      >
        <div v-if="searching" class="row hint"><LoaderCircle :size="14" class="spin" />正在查找…</div>
        <div v-else-if="!rows.length" class="hint">
          {{
            problem ||
            threadError ||
            (filter === '会话'
              ? '未找到其他会话，试试输入标题关键词'
              : '未找到匹配项，按 Esc 关闭后可发送原文')
          }}
        </div>
        <button
          v-else
          v-for="(r, i) in rows"
          :id="id + '-' + i"
          :key="i"
          role="option"
          :aria-selected="cursor === i"
          type="button"
          tabindex="-1"
          :class="[
            'suggest-row',
            {
              pointed: cursor === i,
              'skill-row': match?.kind === 'skill' && !needsProject,
              'thread-row': r.thread,
            },
          ]"
          :title="r.title || r.note"
          @pointermove="cursor = i"
          @click="r.run"
        >
          <component :is="r.icon" :size="16" />
          <span class="truncate">{{ r.label }}</span>
          <small class="truncate">{{ r.note }}</small>
          <CornerDownLeft class="ml" v-if="cursor === i" :size="13" />
        </button>
      </div>
      <div v-if="match?.kind === 'file'" class="mention-hint truncate">
        {{
          filter === '会话' || rows[cursor]?.thread
            ? '只发送标题和 ID，Codex 可在本轮按需读取或搜索'
            : heading
        }}
      </div>
    </div>
  </div>
</template>
<style scoped>
.receiving {
  border-color: var(--accent);
  background: var(--highlight);
}
.attachments {
  padding: 3px 3px 8px;
  gap: 9px;
  min-width: 0;
  max-width: 100%;
}
.attachment {
  flex: none;
  background: var(--surface);
  height: 36px;
  max-width: 180px;
  gap: 6px;
  color: var(--normal);
  border-radius: 9px;
  padding: 4px 4px 4px 9px;
  border: 1px solid var(--edge);
  font-size: 12px;
}
.attachment.image {
  padding: 0;
  height: 52px;
  width: 60px;
  justify-content: center;
  position: relative;
  overflow: hidden;
}
.attachment.thread {
  max-width: min(245px, 90%);
  background: var(--highlight);
  border-color: color-mix(in srgb, var(--accent) 28%, var(--edge));
}
.thread-chip {
  color: var(--text);
  gap: 6px;
  min-width: 0;
  height: 100%;
}
.thread-chip svg {
  color: var(--accent);
}
.thread-preview {
  width: min(510px, 90vw);
  max-height: 80vh;
  border: 1px solid var(--edge);
  background: var(--surface);
  color: var(--text);
  padding: 16px;
  border-radius: 14px;
  box-shadow: 0 16px 64px #0003;
  font-size: 14px;
}
.thread-preview small,
.thread-preview p {
  display: block;
  color: var(--muted);
  font-size: 12px;
  margin: 4px 0 10px;
}
.thread-preview code {
  display: block;
  background: var(--raised);
  padding: 10px;
  margin-bottom: 10px;
  border-radius: 9px;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.thumbnail,
.thumbnail img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.attachment button.remove {
  width: 19px;
  height: 19px;
  border-radius: 50%;
}
.remove svg {
  width: 13px;
  height: 13px;
}
.image button.remove {
  position: absolute;
  right: 3px;
  top: 3px;
  background: #101214b5;
  color: white;
}
.image button.remove:hover {
  background: #111;
}
.shortcut svg {
  width: 15px;
  height: 15px;
}
.shortcut,
.add-file {
  width: 26px;
  height: 26px;
}
.shortcut {
  margin-left: -3px;
}
.shortcut:hover,
.add-file:hover {
  color: var(--accent);
}
.suggest {
  position: fixed;
  inset: auto;
  padding: 5px;
  margin: 0;
  overflow: hidden;
  color: var(--text);
  border: 1px solid var(--edge);
  background: var(--surface);
  box-shadow:
    0 14px 45px #0003,
    0 3px 10px #0002;
  border-radius: 14px;
  font-size: 13px;
}
.suggest:popover-open {
  display: flex;
  flex-direction: column;
}
.suggest .scroll {
  min-height: 0;
  overscroll-behavior: contain;
}
.menu-heading,
.hint {
  padding: 8px 10px 10px;
  color: var(--muted);
  font-size: 12px;
}
.menu-heading .ml {
  font-size: 11px;
  white-space: nowrap;
  color: var(--dim);
}
.mention-filters {
  gap: 2px;
}
.mention-filters button {
  padding: 4px 9px;
  border-radius: 6px;
}
.mention-filters button[aria-pressed='true'] {
  background: var(--highlight);
  color: var(--accent);
  font-weight: 550;
}
.mention-hint {
  border-top: 1px solid var(--border);
  margin: 4px 5px 0;
  padding: 7px 5px 2px;
  color: var(--muted);
  font-size: 11.5px;
  flex-shrink: 0;
}
.hint {
  text-align: left;
  overflow-wrap: anywhere;
}
.suggest-row {
  width: 100%;
  justify-content: start;
  padding: 9px 10px;
  gap: 10px;
  text-align: left;
  color: var(--normal);
}
.suggest-row > svg,
.suggest-row small {
  color: var(--muted);
}
.suggest-row small {
  font-size: 12px;
  flex-shrink: 2;
}
.suggest-row > span {
  flex: none;
  max-width: 65%;
}
.thread-row > span {
  max-width: 53%;
}
.thread-row small {
  margin-left: auto;
}
.thread-row .ml {
  margin-left: 0;
}
.skill-row {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) 13px;
  row-gap: 2px;
  padding-block: 7px;
}
.skill-row > span {
  max-width: 100%;
}
.skill-row > svg {
  grid-row: 1 / 3;
}
.skill-row .ml {
  grid-column: 3;
}
.skill-row small {
  grid-column: 2;
}
.suggest-row.pointed {
  background: var(--hover);
  color: var(--text);
}
.suggest-row.pointed svg {
  color: var(--accent);
}
@container (max-width:635px) {
  .tools .shortcut {
    display: none;
  }
}
@media (max-width: 1030px) {
  .entry-tools .shortcut {
    display: none;
  }
}
</style>
