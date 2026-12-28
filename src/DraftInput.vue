<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch, type Component } from 'vue'
import {
  AtSign,
  Brain,
  CornerDownLeft,
  Cpu,
  Eye,
  FileCode2,
  FileDiff,
  FileSearch,
  FileSymlink,
  FileText,
  Folder,
  FolderPlus,
  History,
  Image as ImageIcon,
  ListChecks,
  LoaderCircle,
  Maximize2,
  MessageSquare,
  Minimize2,
  Paperclip,
  Plus,
  Search,
  Shield,
  Sparkles,
  X,
} from 'lucide-vue-next'
import {
  chooseFolder,
  isTemporary,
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
  turnReviewEdits,
  type Session,
  type Thread,
} from './board'
import { attach, attachResource, preview, reading, type Draft, type FileSource } from './draft'
import { usePrediction } from './prediction'
import DraftActions from './DraftActions.vue'
import { chooseFiles, droppedFiles, pastedFiles } from './localFiles'
import { longText } from './textPreview'
import PasteEditor from './PasteEditor.vue'
import ReplyQuotes from './ReplyQuotes.vue'
import { foldPaste, outsidePastes, type PasteRange } from './pastes'
import { skillSources, useSkillSuggestions, type SkillSource } from './skillSuggestions'
import { attachThread, threadChoices } from './threadReferences'
import {
  byId,
  expandResources,
  label as resourceLabel,
  matches,
  previewResource,
  ordinaryResources,
} from './resources'
import {
  fileToken,
  isMarkdown,
  isPreviewImage,
  isWebUrl,
  previewInputs,
  webLinksIn,
  type InsertRange,
} from './fileRefs'

const props = defineProps<{
  draft: Draft
  cwd: string
  session?: Session
  intro?: boolean
  label?: string
  hint?: string
  editing?: boolean
  noAppSkill?: boolean
}>()
const emit = defineEmits<{ submit: []; steer: []; new: []; project: [path: string]; diff: [] }>()
const area = ref<HTMLTextAreaElement>(),
  rich = ref<InstanceType<typeof PasteEditor>>(),
  picker = ref<HTMLInputElement>(),
  menu = ref<HTMLDivElement>(),
  root = ref<HTMLDivElement>()
const dragging = ref(false),
  cursor = ref(0),
  busy = ref(false),
  problem = ref('')
const id = useId()
const { suggestion, dismiss: dismissPrediction, composing } = usePrediction(
  () => props.editing ? undefined : props.session,
  root,
)
const textInfo = computed(() => {
  const { text, pastes = [], mentions = [] } = props.draft
  return longText(outsidePastes(text, [...pastes, ...mentions].sort((a, b) => a.from - b.from)))
})
function focusInput() {
  if (rich.value) rich.value.focus()
  else area.value?.focus({ preventScroll: true })
}
function focused() {
  return rich.value?.focused() ?? area.value === document.activeElement
}
function selection() {
  if (rich.value) return rich.value.selection()
  const el = area.value
  if (!el) return
  const start = el.selectionStart
  return { start, end: el.selectionEnd, left: el.value.slice(Math.max(0, start - 513), start) }
}
watch(
  () => props.draft,
  () => {
    if (focused()) nextTick(focusInput)
  },
)
const enlarged = ref(false)
watch([() => props.draft, () => !!textInfo.value], () => {
  enlarged.value = false
})
function toggleEditor() {
  enlarged.value = !enlarged.value
  focusInput()
}
const placeholder = computed(
  () =>
    props.hint ||
    (props.session?.active
      ? '补充要求，Ctrl+Enter 立即引导，Enter 排队…'
      : (props.session ? (props.session.threadId ? '继续对话' : '输入任务') : '描述你想让 Codex 完成的任务') +
        '，@ 引用文件、会话或资源，/ 查看命令'),
)
async function addFiles(source: Promise<FileSource[]>) {
  const draft = props.draft
  draft.pendingFiles = (draft.pendingFiles || 0) + 1
  close()
  try {
    const files = await source
    if (!files.length || draft !== props.draft) return
    attach(draft, files, toast)
    focusInput()
  } catch (e) {
    toast(message(e))
  } finally {
    draft.pendingFiles--
  }
}
function addDrop(event: DragEvent) {
  if (event.dataTransfer?.files.length) void addFiles(droppedFiles(event))
}
defineExpose({ addDrop, focus: focusInput })
function pick() {
  if (window.mygo?.platform) void addFiles(chooseFiles())
  else picker.value?.click()
}
function picked() {
  if (!picker.value) return
  attach(
    props.draft,
    Array.from(picker.value.files || [], (file) => ({ file })),
    toast,
  )
  picker.value.value = ''
  focusInput()
}
function remove(i: number) {
  props.draft.files.splice(i, 1)
  focusInput()
}
let cancelPasteFallback: (() => void) | undefined
onBeforeUnmount(() => cancelPasteFallback?.())
// WebView2 may skip the paste event for Explorer file lists. Keep the draft
// pending until the normal paste wins or native file paths are available.
function waitForPaste() {
  cancelPasteFallback?.()
  const draft = props.draft
  void addFiles(
    new Promise<FileSource[]>((resolve) => {
      const timer = setTimeout(() => {
        cancelPasteFallback = undefined
        resolve(draft === props.draft && focused() ? pastedFiles() : [])
      }, 80)
      cancelPasteFallback = () => {
        clearTimeout(timer)
        cancelPasteFallback = undefined
        resolve([])
      }
    }),
  )
}
function paste(e: ClipboardEvent) {
  cancelPasteFallback?.()
  if (e.clipboardData?.files.length) {
    e.preventDefault()
    void addFiles(pastedFiles(e.clipboardData.files))
  } else if (e.clipboardData?.types.includes('text/plain')) {
    const text = e.clipboardData.getData('text/plain')
    const range = selection()
    if (!range) return
    const fold = foldPaste(text) && !isWebUrl(text.trim())
    const links = fold ? [] : webLinksIn(text)
    if (!fold && !links.length) return
    e.preventDefault()
    close()
    insertBlock(range, text, fold ? 'paste' : links)
  } else if (window.mygo?.platform) {
    void addFiles(pastedFiles())
  }
}
function insertBlock(
  range: { start: number; end: number },
  text: string,
  kind: 'file' | 'paste' | PasteRange[],
) {
  const draft = props.draft
  const insert = () => {
    if (props.draft === draft) rich.value?.replace(range.start, range.end, text, kind)
  }
  if (rich.value) insert()
  else {
    if (kind === 'paste') draft.pastes = []
    else draft.mentions = []
    nextTick(insert)
  }
}
function drop(e: DragEvent) {
  dragging.value = false
  // A session's pane already handles drops over its entire surface.
  if (!props.session || props.editing) addDrop(e)
}

type Match = { kind: 'file' | 'command' | 'skill'; start: number; end: number; query: string }
type Row = {
  label: string
  note: string
  icon: Component
  run: () => void
  title?: string
  thread?: boolean
  previewPath?: string
  source?: SkillSource
  tag?: string
}
type Result = { path: string; match_type: string }
const match = ref<Match>()
const files = ref<Result[]>([])
const skillSearch = ref<HTMLInputElement>()
const skillOpen = computed(() => match.value?.kind === 'skill')
const {
  source: skillSource,
  query: skillQuery,
  groups: skillGroups,
  rows: skillRows,
  loading: skillLoading,
  status: skillStatus,
} = useSkillSuggestions(
  props,
  () => (skillOpen.value ? match.value?.query : undefined),
  () => replace(''),
)
const filters = ['全部', '文件', '会话', '资源'] as const
const filter = ref<(typeof filters)[number]>('全部')
const threads = ref<Thread[]>([])
const threadBusy = ref(false)
const threadError = ref('')
const needsProject = computed(() => match.value?.kind === 'file' && !props.cwd)
const heading = computed(() =>
  needsProject.value
    ? '先选择项目'
    : match.value?.kind === 'command'
      ? '快捷命令'
      : skillOpen.value
        ? '技能 · ' + skillSource.value
        : '项目文件 · ' + nameOf(props.cwd),
)
function searchSkills() {
  skillSearch.value?.focus({ preventScroll: true })
  skillSearch.value?.select()
}
function clearSkillSearch() {
  skillQuery.value = ''
  searchSkills()
}
function skillKeys(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
    focusInput()
  } else if (
    ['ArrowUp', 'ArrowDown'].includes(event.key) ||
    (event.target === skillSearch.value && event.key === 'Enter')
  ) {
    keys(event)
  }
}

function inspect() {
  const range = selection()
  if (!range || !focused() || range.start !== range.end) return close()
  const { end, left } = range
  const file =
    filter.value === '会话' || filter.value === '资源'
      ? left.match(/(?:^|[^a-zA-Z0-9_.+@-])(@[^\n@"]*)$/u)
      : left.match(/(?:^|[^a-zA-Z0-9_.+@-])(@[^\s@"]*)$/u)
  const command = left.match(/(?:^|\s)(\/skills[ \t][^\s]*|\/[\w\p{L}-]*)$/u)
  const skillToken = left.match(/(?:^|[^a-zA-Z0-9_$])(\$[\w\p{L}.-]*)$/u)
  const token = file?.[1] || command?.[1] || skillToken?.[1]
  if (!token || token.length > 512) return close()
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
function blur(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && menu.value?.contains(event.relatedTarget)) return
  // Let the preview take focus for native text selection and its context menu.
  if (document.querySelector<HTMLElement>('.source-peek:popover-open')?.dataset.picker !== id) close()
}
function captureInsertion(anchor: HTMLElement): InsertRange | undefined {
  const { draft, cwd } = props
  const before = draft.text
  const path = anchor.dataset.source
  const picker = menu.value?.contains(anchor)
  const chip = rich.value?.filePosition(anchor)
  const caret = selection()?.end
  if (!path || caret === undefined) return
  const range = picker
    ? match.value
    : chip !== undefined
      ? { start: chip, end: chip + 1 }
      : { start: caret, end: caret }
  if (!range) return
  return (selected) => {
    if (!root.value?.isConnected || props.draft !== draft || props.cwd !== cwd || before !== draft.text)
      return false
    close()
    insertBlock(range, fileToken(path, selected), 'file')
    return true
  }
}
onMounted(() => {
  previewInputs.set(root.value!, captureInsertion)
})
onBeforeUnmount(() => {
  if (root.value) previewInputs.delete(root.value)
})
function replace(text: string, again = false) {
  const range = match.value ?? selection()
  if (!range) return
  const { start, end } = range
  if (rich.value) rich.value.replace(start, end, text)
  else if (area.value) {
    const el = area.value
    el.setRangeText(text, start, end, 'end')
    props.draft.text = el.value
    focusInput()
  }
  close()
  if (again) inspect()
}
function insert(token: string) {
  const range = selection()
  if (!range) return
  const prefix = match.value ? range.left.slice(0, match.value.start - range.start) : range.left
  replace((prefix && !/\s$/.test(prefix) ? ' ' : '') + token, true)
}
function insertPrediction(text: string) {
  close()
  replace(text)
  // ChoiceMenu restores focus to its trigger after emitting the selection.
  nextTick(focusInput)
}
function applyOptimization(parts: string[]) {
  close()
  if (rich.value) rich.value.replaceParts(parts)
  else if (area.value && parts.length === 1) {
    const el = area.value
    el.setRangeText(parts[0], 0, el.value.length, 'end')
    props.draft.text = el.value
  }
  nextTick(focusInput)
}
function option(kind: string) {
  replace('')
  const button = root.value?.querySelector<HTMLButtonElement>('.choice-trigger.' + kind)
  const panel = button?.closest<HTMLElement>('.session-popover')
  if (panel && !panel.matches(':popover-open')) {
    panel.showPopover()
    requestAnimationFrame(() => button?.click())
  } else button?.click()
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
  command('attach', '添加文件或图片', Paperclip, () => {
    replace('')
    pick()
  })
  if (!props.editing && turnReviewEdits(props.session))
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
    navigate('history', {
      project: props.cwd && isTemporary(props.cwd) ? '' : props.cwd,
      fromSession: props.intro ? '' : props.session?.key,
    })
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
            focusInput()
            inspect()
          }
        },
      },
    ]
  }
  if (m.kind === 'command')
    return commands().filter((row) => (row.label + ' ' + row.note).toLowerCase().includes(q))
  if (m.kind === 'skill') return skillRows.value
  return files.value.map((f) => {
    const path = f.path.replaceAll('\\', '/'),
      dir = f.match_type === 'directory',
      name = nameOf(path)
    return {
      label: name + (dir ? '/' : ''),
      note: path.slice(0, -name.length),
      title: path,
      previewPath: dir ? undefined : path,
      icon: dir ? Folder : isPreviewImage(path) ? ImageIcon : isMarkdown(path) ? FileText : FileCode2,
      run: () => {
        const p = path + (dir ? '/' : '')
        const token = fileToken(p)
        if (dir) return replace(token + ' ')
        if (match.value) insertBlock(match.value, token, 'file')
        close()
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
const resourceRows = computed<Row[]>(() =>
  ordinaryResources.value
    .filter((r) => matches(r, match.value?.query || ''))
    .map((r) => ({
      icon: FileText,
      label: r.name,
      note: resourceLabel(r),
      title: previewResource(r.id).slice(0, 500),
      run() {
        replace('')
        attachResource(props.draft, r)
      },
    })),
)
function insertResource(i: number, id: string) {
  try {
    const text = expandResources([id]).text
    props.draft.files.splice(i, 1)
    focusInput()
    replace(text + '\n')
  } catch (e) {
    toast(message(e))
  }
}
const rows = computed(() => {
  if (match.value?.kind !== 'file' || filter.value === '文件') return fileRows.value
  if (filter.value === '会话') return sessionRows.value
  if (filter.value === '资源') return resourceRows.value
  const primary = fileRows.value
  const references = [...resourceRows.value, ...sessionRows.value]
  if (!references.length) return primary
  if (needsProject.value && match.value.query) return [...references, ...primary]
  return [...primary.slice(0, 3), ...references.slice(0, 4), ...primary.slice(3), ...references.slice(4)]
})
const searching = computed(() =>
  skillOpen.value ? skillLoading.value : busy.value || (threadBusy.value && !rows.value.length),
)
watch([skillSource, skillQuery], () => {
  cursor.value = 0
})

watch([match, filter], ([m, scope], _, cleanup) => {
  threads.value = []
  threadError.value = ''
  threadBusy.value = false
  if (m?.kind !== 'file' || scope === '文件' || scope === '资源') return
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

watch([match, () => props.cwd, filter], ([m, cwd, scope], _, cleanup) => {
  cursor.value = 0
  problem.value = ''
  busy.value = false
  files.value = []
  if (m?.kind !== 'file' || !cwd || scope === '会话' || scope === '资源') return
  busy.value = true
  let stale = false
  const timer = setTimeout(
    async () => {
      try {
        const result = await request<{ files: Result[] }>('fuzzyFileSearch', {
          roots: [cwd],
          query: m.query,
          cancellationToken: id,
        })
        if (!stale)
          files.value = result.files.filter(
            (f) => !/^(?:[a-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(f.path),
          )
      } catch (e) {
        if (!stale) problem.value = message(e)
      } finally {
        if (!stale) busy.value = false
      }
    },
    m.query ? 110 : 0,
  )
  cleanup(() => {
    stale = true
    clearTimeout(timer)
  })
})
const menuAnchor = new ResizeObserver(place)
function place() {
  const el = menu.value
  const box = root.value?.getBoundingClientRect()
  if (!el || !box || !el.matches(':popover-open')) return
  const above = box.top - 16
  const below = innerHeight - box.bottom - 16
  const limit = skillOpen.value ? 420 : 330
  const up = above >= below || above >= limit - 10
  // Leave room for the search field, filters and a full result even with a tall draft.
  const minimum = skillOpen.value ? Math.min(195, innerHeight - 20) : 0
  el.style.width = Math.min(425, Math.max(290, box.width), innerWidth - 24) + 'px'
  el.style.maxHeight = Math.max(minimum, Math.min(limit, up ? above : below)) + 'px'
  el.style.left = Math.max(10, Math.min(box.left, innerWidth - el.offsetWidth - 10)) + 'px'
  const top = up ? box.top - el.offsetHeight - 6 : box.bottom + 6
  el.style.top = Math.max(10, Math.min(top, innerHeight - el.offsetHeight - 10)) + 'px'
}
function outside(e: Event) {
  if (e.target instanceof Element && e.target.closest<HTMLElement>('.source-peek')?.dataset.picker === id)
    return
  if (e.target instanceof Node && !root.value?.contains(e.target)) close()
}
function cleanup() {
  menuAnchor.disconnect()
  window.removeEventListener('scroll', place, true)
  window.removeEventListener('resize', place)
  window.removeEventListener('pointerdown', outside, true)
}
watch(
  [
    match,
    filter,
    skillSource,
    skillQuery,
    () => rows.value.length,
    searching,
    problem,
    threadError,
    skillStatus,
  ],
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
      if (root.value) menuAnchor.observe(root.value)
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
  if (skillOpen.value && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    searchSkills()
    return
  }
  if (window.mygo?.platform === 'win32' && e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'v')
    waitForPaste()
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
  } else if (
    suggestion.value &&
    (e.key === 'Tab' || e.key === 'Escape') &&
    !e.shiftKey &&
    !e.altKey &&
    !e.ctrlKey &&
    !e.metaKey
  ) {
    e.preventDefault()
    e.stopPropagation()
    const text = suggestion.value
    dismissPrediction()
    if (e.key === 'Escape' || props.draft.text) return
    if (rich.value) rich.value.replace(0, 0, text)
    else {
      props.draft.text = text
      nextTick(() => area.value?.setSelectionRange(text.length, text.length))
    }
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
    :data-draft-input="id"
    :class="[session ? 'composer' : 'entry', { receiving: dragging, predicting: !!suggestion }]"
    @compositionstart.capture="composing = true"
    @compositionend.capture="composing = false"
    @beforeinput.capture="dismissPrediction"
    @dragover.prevent="dragging = !!$event.dataTransfer?.types.includes('Files')"
    @dragleave="dragging = false"
    @drop.prevent="drop"
  >
    <input type="file" ref="picker" hidden multiple @change="picked" />
    <slot name="before" />
    <ReplyQuotes v-if="draft.quotes?.length" :quotes="draft.quotes" @done="focusInput" />
    <div v-if="draft.files.length" class="attachments row scroll">
      <div
        v-for="(file, i) in draft.files"
        :key="i"
        class="attachment row"
        :class="file.kind"
        :title="file.kind === 'path' ? '发送本地路径 · ' + file.data : file.name"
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
        <template v-else-if="file.kind === 'resource' && file.data">
          <button
            class="thread-chip"
            :popovertarget="id + '-resource-' + i"
            :title="'预览资源 · ' + file.name"
          >
            <Sparkles v-if="byId(file.data)?.skill" :size="14" class="accent" /><FileText v-else :size="14" />
            {{ byId(file.data)?.name || '已失效 · ' + file.name }}
          </button>
          <div popover="auto" class="thread-preview" :id="id + '-resource-' + i">
            <strong>{{ byId(file.data)?.skill ? '技能指令 · 资源库' : '资源上下文' }}</strong>
            <pre class="scroll" style="white-space: pre-wrap; max-height: 250px; overflow-wrap: anywhere">{{
              previewResource(file.data)
            }}</pre>
            <button class="plain" @click="insertResource(i, file.data!)">转为可编辑文本</button>
          </div>
        </template>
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
            <p class="hint-title">
              只发送标题和 ID
              <InfoHint label="引用会话" text="Codex 可在本轮按需读取、搜索原会话的文字。" />
            </p>
          </div>
        </template>
        <template v-else-if="file.kind === 'path'">
          <FileSymlink :size="15" /><span class="truncate">{{ file.name }}</span
          ><small>路径</small>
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
    <div v-if="textInfo" class="row text-info">
      <span class="truncate">{{ textInfo.label }}</span>
      <button v-if="!editing" class="ml" :aria-expanded="enlarged" @click="toggleEditor">
        <Minimize2 v-if="enlarged" :size="13" /><Maximize2 v-else :size="13" />
        {{ enlarged ? '收起' : '展开编辑' }}
      </button>
    </div>
    <div v-if="suggestion" class="prediction" role="status">
      <span>{{ suggestion }}</span>
      <kbd aria-label="按 Tab 填入建议">Tab</kbd>
    </div>
    <PasteEditor
      v-if="draft.pastes || draft.mentions"
      ref="rich"
      :draft="draft"
      :cwd="cwd"
      :label="label || (suggestion ? '继续对话' : undefined)"
      :placeholder="suggestion ? '' : placeholder"
      :enlarged="enlarged"
      @paste="paste"
      @inspect="inspect"
      @blur="blur"
      @key-action="keys"
    />
    <textarea
      v-else
      ref="area"
      v-model="draft.text"
      :class="{ enlarged }"
      :rows="session ? 1 : 2"
      :aria-label="label || (suggestion ? '继续对话' : undefined)"
      :placeholder="suggestion ? '' : placeholder"
      :aria-expanded="!!match"
      aria-autocomplete="list"
      :aria-controls="id"
      :aria-activedescendant="match && rows.length ? id + '-' + cursor : undefined"
      @paste="paste"
      @input="inspect"
      @click="inspect"
      @blur="blur"
      @keydown="keys"
      @keyup.left="inspect"
      @keyup.right="inspect"
      @keyup.home="inspect"
      @keyup.end="inspect"
    ></textarea>
    <div :class="['row', session ? 'tools' : 'entry-tools', { 'composer-tools': $slots.settings }]">
      <DraftActions
        :draft="draft"
        :session="session"
        :intro="intro"
        :editing="editing"
        :cwd="cwd"
        @attach="pick"
        @insert="insert"
        @open="dismissPrediction"
        @apply="applyOptimization"
        @predict="insertPrediction"
      >
        <template #access><slot name="access" /></template>
        <template #actions><slot name="actions" /></template>
      </DraftActions>
      <div v-if="$slots.settings" class="row composer-end ml">
        <slot name="role" />
        <div class="row model-send">
          <slot name="settings" />
          <slot />
        </div>
      </div>
      <slot v-else />
    </div>
    <div popover="manual" ref="menu" class="suggest" :data-source-root="cwd" @mousedown.prevent>
      <div v-if="skillOpen" class="skill-header" @keydown="skillKeys" @focusout="blur">
        <div class="searchbar skill-search">
          <Search aria-hidden="true" />
          <input
            ref="skillSearch"
            v-model="skillQuery"
            placeholder="搜索技能名称或描述"
            aria-label="搜索技能"
            aria-keyshortcuts="Control+F"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            :aria-controls="id"
            :aria-activedescendant="rows.length ? id + '-' + cursor : undefined"
            @mousedown.stop
          />
          <button
            v-if="skillQuery"
            type="button"
            class="icon"
            aria-label="清空技能搜索"
            @click="clearSkillSearch"
          >
            <X />
          </button>
        </div>
        <div class="row mention-filters skill-filters" role="group" aria-label="技能来源">
          <button
            v-for="mode in ['全部', ...skillSources] as const"
            :key="mode"
            type="button"
            :aria-pressed="skillSource === mode"
            @click="skillSource = mode"
          >
            {{ mode }}
          </button>
          <span class="ml">{{ rows.length }} 项</span>
        </div>
      </div>
      <div v-else class="row menu-heading">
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
        class="item-list scroll"
        role="listbox"
        :aria-label="match?.kind === 'file' ? '引用' + filter : heading"
      >
        <div v-if="searching" class="row hint"><LoaderCircle :size="14" class="spin" />正在查找…</div>
        <div v-else-if="!rows.length" class="hint">
          {{
            (skillOpen && skillStatus) ||
            problem ||
            threadError ||
            (filter === '会话'
              ? '未找到其他会话，试试输入标题关键词'
              : '未找到匹配项，按 Esc 关闭后可发送原文')
          }}
        </div>
        <template v-else v-for="(r, i) in rows" :key="r.previewPath ?? i">
          <div
            v-if="r.source && skillSource === '全部' && r.source !== rows[i - 1]?.source"
            class="row skill-group"
            role="presentation"
          >
            {{ r.source }}<span>{{ skillGroups[r.source].length }}</span>
            <span v-if="r.source === '项目内'" class="truncate ml" :title="cwd">{{ nameOf(cwd) }}</span>
          </div>
          <div class="suggest-item" @pointermove="cursor = i">
            <button
              :id="id + '-' + i"
              role="option"
              :aria-selected="cursor === i"
              type="button"
              tabindex="-1"
              :class="[
                'suggest-row',
                {
                  pointed: cursor === i,
                  'skill-row': !!r.source,
                  'thread-row': r.thread,
                },
              ]"
              :aria-label="
                r.source ? [r.label, r.source, r.tag, r.note].filter(Boolean).join(' · ') : undefined
              "
              :title="r.title || r.note"
              @click="r.run"
            >
              <component :is="r.icon" :size="16" />
              <span v-if="r.source" class="skill-title">
                <span class="truncate">{{ r.label }}</span><span v-if="r.tag" class="skill-source">{{
                  r.tag
                }}</span>
              </span>
              <span v-else class="truncate">{{ r.label }}</span>
              <small class="truncate">{{ r.note }}</small>
              <CornerDownLeft class="ml" v-if="cursor === i" :size="13" />
            </button>
            <button
              v-if="r.previewPath"
              type="button"
              class="suggest-eye"
              tabindex="-1"
              :aria-label="'预览文件 ' + r.previewPath"
              :data-source="r.previewPath"
            >
              <Eye :size="15" />
            </button>
          </div>
        </template>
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
/* Size the two ends independently of the number of visible tools. */
.row.composer-tools {
  container: composer-tools / inline-size;
  flex-wrap: nowrap;
  gap: 8px;
}
.composer-end {
  --role-min: 108px;
  --control-gap: 8px;
  max-width: min(max(56%, 204px), calc(100% - 102px));
  min-width: 0;
  gap: var(--control-gap);
  justify-content: flex-end;
}
.model-send {
  flex-shrink: 0;
  min-width: 0;
  max-width: calc(100% - var(--role-min) - var(--control-gap));
  gap: var(--control-gap);
}
.composer-end :deep(.role-select) {
  min-width: var(--role-min);
}
.composer-end :deep(.session-settings span) {
  flex: none;
  max-width: 4em;
  overflow: hidden;
  text-overflow: ellipsis;
}
@container composer-tools (max-width: 480px) {
  .composer-end {
    --role-min: 74px;
  }
  .composer-end :deep(.role-select) {
    padding-inline: 3px;
  }
  .composer-end :deep(.role-select svg),
  .composer-end :deep(.session-settings span) {
    display: none;
  }
  .composer-end :deep(.session-settings) {
    padding-inline: 3px;
  }
}
@container composer-tools (max-width: 275px) {
  .composer-end {
    --role-min: 30px;
  }
  .composer-end :deep(.role-select) {
    gap: 0;
  }
  .composer-end :deep(.role-select .truncate) {
    display: none;
  }
}
@container composer-tools (max-width: 205px) {
  .composer-end {
    --role-min: 24px;
    --control-gap: 4px;
    max-width: calc(100% - 84px);
  }
  .composer-end :deep(.role-select) {
    padding-inline: 0;
  }
  .composer-tools :deep(.send) {
    width: 24px;
    height: 24px;
  }
}
@container composer-tools (max-width: 175px) {
  .composer-end {
    max-width: none;
  }
}
.composer.predicting {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}
.predicting > textarea,
.predicting > .paste-editor,
.prediction {
  grid-area: 1 / 1;
}
.prediction {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 0 4px;
  color: var(--muted);
  font-size: var(--draft-size, var(--type-item));
  line-height: 1.65;
  overflow-wrap: anywhere;
  pointer-events: none;
  user-select: none;
}
.prediction kbd {
  flex: none;
  margin-top: 1px;
  padding: 0 5px;
  border: 1px solid var(--edge);
  border-radius: var(--radius-chip);
  background: var(--field);
  font-size: 11px;
}
.receiving {
  border-color: var(--accent);
  background: var(--highlight);
}
.text-info {
  margin: 0 2px 6px;
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.text-info button {
  gap: 5px;
  padding: 2px 5px;
}
.entry textarea.enlarged,
.composer textarea.enlarged {
  height: min(340px, 40vh, 44cqh);
  max-height: none;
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
  border-radius: var(--radius-button);
  padding: 4px 4px 4px 9px;
  border: 1px solid var(--edge);
  font-size: 12px;
}
.attachment.image {
  padding: 4px;
  height: 52px;
  gap: var(--item-gap);
}
.attachment.path {
  max-width: min(240px, 90%);
}
.attachment.path small {
  flex: none;
  color: var(--muted);
  font-size: 11px;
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
  border-radius: var(--radius-popover);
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
  border-radius: var(--radius-button);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.thumbnail {
  width: 52px;
  height: 100%;
  border-radius: var(--radius-small);
  overflow: hidden;
}
.thumbnail img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.attachment button.remove {
  flex: none;
  width: 19px;
  height: 19px;
  border-radius: 50%;
}
.remove svg {
  width: 13px;
  height: 13px;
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
  border-radius: var(--radius-popover);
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
  gap: 4px;
}
.mention-filters button {
  padding: 4px 9px;
  border-radius: var(--radius-small);
}
.mention-filters button[aria-pressed='true'] {
  background: var(--highlight);
  color: var(--accent);
  font-weight: 550;
}
.skill-header {
  display: grid;
  gap: 8px;
  padding: 5px 5px 8px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 4px;
}
.skill-search {
  width: 100%;
  height: 34px;
  padding: 0 8px;
}
.skill-search .icon {
  width: 22px;
  height: 22px;
}
.skill-filters {
  flex-wrap: wrap;
  color: var(--normal);
}
.skill-filters button {
  min-width: 48px;
  font-weight: 550;
}
.skill-filters .ml,
.skill-group {
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.skill-group {
  padding: 8px 10px 1px;
  font-weight: 550;
}
.skill-group:first-child {
  padding-top: 4px;
}
.skill-group span {
  font-weight: 400;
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
.suggest-item {
  display: flex;
  align-items: center;
  gap: var(--item-gap);
}
.suggest-eye {
  flex: none;
  width: 28px;
  height: 28px;
  color: var(--muted);
  border-radius: var(--radius-trigger);
}
.suggest-eye:not(:disabled):hover {
  color: var(--accent);
  background: var(--highlight);
}
.suggest-row {
  flex: 1;
  min-width: 0;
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
.skill-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 14px;
}
.skill-source {
  color: var(--accent);
  background: var(--highlight);
  border-radius: var(--radius-chip);
  padding: 2px 6px;
  font-size: 12px;
  flex: none;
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
  font-size: 13px;
}
.suggest-row.pointed {
  background: var(--hover);
  color: var(--text);
}
.suggest-row.pointed svg {
  color: var(--accent);
}
</style>
