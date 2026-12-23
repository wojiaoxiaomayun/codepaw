<script lang="ts">
import MarkdownIt from 'markdown-it'
import { isDiagram } from './diagrams'
import { installFileRefs, mentionsIn } from './fileRefs'
const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
md.disable('image')
// Require an explicit scheme so filenames and package names stay local.
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false }).add('//', null)
// Keep conversation content from navigating the privileged desktop webview.
const validateLink = md.validateLink
md.validateLink = (url) => validateLink(url) || /^file:\/\/\/[a-z]:\//i.test(url)
installFileRefs(md)
// Keep the renderer responsible for escaping all code and language hints.
// The static button is outside <pre>, so copying captures just the source.
for (const rule of ['fence', 'code_block'] as const) {
  const render = md.renderer.rules[rule]!
  md.renderer.rules[rule] = (tokens, idx, options, env, self) => {
    const token = tokens[idx]
    if (env?.reply && Array.isArray(env.diagrams) && isDiagram(token.info, token.content)) {
      env.diagrams.push(token.content)
      return '<div class="diagram-slot"></div>\n'
    }
    const code = render(tokens, idx, options, env, self)
    if (!env?.reply) return code
    return (
      '<div class="code-block"><button type="button" class="icon copy-code" aria-label="复制代码" title="复制代码"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1"/></svg></button>' +
      code +
      '</div>'
    )
  }
}
// A message can leave the mounted window and come back while a detail is open.
const expanded = new WeakMap<Item, Set<number>>()
</script>
<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch, watchPostEffect } from 'vue'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FileSymlink,
  ImageOff,
  MessageSquare,
  MessageSquareQuote,
  Pencil,
} from 'lucide-vue-next'
import { openBrowser, type Item } from './board'
import { call } from 'mygo-runtime'
import type { EditSummary } from './turnChanges'
import { documentCandidates } from './documents'
import DocumentFile from './DocumentFile.vue'
import { preview } from './draft'
import { copy } from './messageActions'
import { messageText, userImages, userSections, userText } from './messageContent'
import { longText } from './textPreview'
import { pasteLabel } from './pastes'
import { openReference } from './threadReferences'
import DiagramBlock from './DiagramBlock.vue'
import ReplyActions from './ReplyActions.vue'
import TurnEdits from './TurnEdits.vue'
const props = defineProps<{
  item: Item
  cwd: string
  reported?: EditSummary
  forking?: boolean
  reply: boolean
  timed: boolean
}>()
const emit = defineEmits<{ review: [path: string]; edit: []; fork: [turnId: string] }>()
const it = computed(() => props.item)
const failed = ref(new Set<string>())
const images = computed(() => userImages(it.value))
const prompt = computed(() => userText(it.value))
const sections = computed(() =>
  userSections(it.value, prompt.value).map((part) => ({
    ...part,
    mentions: !part.name && !part.paste ? mentionsIn(part.text) : [],
    name: part.paste ? pasteLabel(part.text) : part.name,
    summary: part.name || part.paste ? undefined : longText(part.text),
  })),
)
const open = computed(() => {
  let set = expanded.get(it.value)
  if (!set) {
    set = reactive(new Set<number>())
    expanded.set(it.value, set)
  }
  return set
})
function toggle(event: Event, key: number) {
  if ((event.target as HTMLDetailsElement).open) open.value.add(key)
  else open.value.delete(key)
}
const text = computed(() => messageText(it.value))
// A large, still-streaming response can receive many deltas per frame.
// Coalesce the expensive Markdown pass without delaying the underlying text.
const markdownSource = ref(text.value)
let pendingRender: ReturnType<typeof setTimeout> | undefined
watch(text, (value) => {
  if (value.length < 4096 || it.value.type === 'reasoning') {
    markdownSource.value = value
  } else if (!pendingRender) {
    pendingRender = setTimeout(() => {
      pendingRender = undefined
      markdownSource.value = text.value
    }, 80)
  }
})
onBeforeUnmount(() => clearTimeout(pendingRender))
const body = computed(() => {
  const diagrams: string[] = []
  const env = { reply: props.reply, diagrams, cwd: props.cwd }
  const tokens = md.parse(markdownSource.value, env)
  const html = md.renderer.render(tokens, md.options, env)
  const documents = props.reply ? documentCandidates(tokens, props.cwd, props.reported) : []
  return { html, diagrams, documents }
})
const documents = shallowRef<string[]>([])
watch(
  () => props.reply && body.value.documents,
  async (paths, _, cleanup) => {
    documents.value = []
    if (!paths || !paths.length) return
    let stale = false
    cleanup(() => (stale = true))
    const found = await call<string[]>('Board.ExistingDocuments', props.cwd, paths).catch(() => [])
    if (!stale && Array.isArray(found)) documents.value = found
  },
  { immediate: true },
)
// Mount Vue controls in place, including inside Markdown lists and blockquotes.
const article = ref<HTMLElement>()
const diagrams = shallowRef<{ target: Element; source: string }[]>([])
watchPostEffect(() => {
  const root = article.value
  if (!root || !body.value.diagrams.length) {
    if (diagrams.value.length) diagrams.value = []
    return
  }
  diagrams.value = Array.from(root.querySelectorAll('.diagram-slot'), (target, i) => ({
    target,
    source: body.value.diagrams[i],
  }))
})
function markdownAction(event: MouseEvent | KeyboardEvent) {
  const target = event.target as Element
  const link = target.closest<HTMLElement>('.web-link')
  if (link?.dataset.url) {
    if (event.type === 'mousedown') {
      // Chromium won't start text selection on a focusable span. Restore
      // keyboard access once the native mousedown action has run.
      link.removeAttribute('tabindex')
      requestAnimationFrame(() => (link.tabIndex = 0))
      return
    }
    if (event instanceof KeyboardEvent) {
      event.preventDefault()
      if (event.repeat) return
    } else if (event.detail && window.getSelection()?.isCollapsed === false) return
    void openBrowser(link.dataset.url)
    return
  }
  if (event.type !== 'click') return
  const button = target.closest('.copy-code')
  const block = button?.parentElement?.querySelector('pre code')
  if (block) void copy(block.textContent || '', '代码')
}
</script>
<template>
  <TurnEdits
    v-if="it.edits"
    :edits="it.edits"
    :cwd="cwd"
    :undo="it.undo"
    :expanded="open.has(-2)"
    @toggle="open.has(-2) ? open.delete(-2) : open.add(-2)"
    @review="emit('review', $event)"
  />
  <div v-else-if="it.type === 'userMessage'" class="user-entry">
    <div class="user-message" :data-source-root="cwd">
      <div v-if="images.length" class="sent-images row">
        <template v-for="({ src, name }, i) in images" :key="i">
          <button v-if="src && !failed.has(src)" title="预览图片" @click="preview = src">
            <img :src="src" :alt="name || '图片附件 ' + (i + 1)" loading="lazy" @error="failed.add(src)" />
          </button>
          <span v-else class="missing-image row" :title="name">
            <ImageOff :size="16" />图片不可用<span v-if="name" class="truncate">{{ name }}</span>
          </span>
        </template>
      </div>
      <template v-for="(section, i) in sections" :key="i">
        <details
          v-if="section.name"
          class="sent-file"
          :class="{ 'sent-thread': section.thread, 'sent-paste': section.paste, 'sent-quote': section.quote }"
          :open="open.has(i)"
          @toggle="toggle($event, i)"
        >
          <summary class="row">
            <MessageSquareQuote v-if="section.quote" class="accent" :size="14" />
            <MessageSquare v-else-if="section.thread" class="accent" :size="14" />
            <FileSymlink v-else-if="section.path" :size="14" />
            <FileCode2 v-else :size="14" />
            <span class="truncate" :title="section.path ? section.text : section.name"
              >{{ section.thread ? '@' : '' }}{{ section.name }}</span
            ><ChevronRight :size="13" class="chev" />
            <button
              class="icon"
              v-if="section.threadId"
              title="打开原会话"
              aria-label="打开原会话"
              @click.stop.prevent="openReference(section.threadId)"
            >
              <ArrowUpRight />
            </button>
          </summary>
          <template v-if="open.has(i) || section.text.length <= 400">
            <pre v-if="section.threadId && !section.text">会话 ID：{{ section.threadId }}</pre>
            <pre v-else>{{ section.text }}</pre>
          </template>
        </details>
        <div v-else-if="section.summary" class="long-message">
          <div v-if="open.has(i)" class="long-body scroll" tabindex="0">{{ section.text }}</div>
          <div v-else class="long-excerpt">{{ section.summary.excerpt }}</div>
          <button
            class="long-toggle"
            :aria-expanded="open.has(i)"
            @click="open.has(i) ? open.delete(i) : open.add(i)"
          >
            <span class="truncate">{{ section.summary.label }}</span>
            <span class="ml">{{ open.has(i) ? '收起' : '展开全文' }}</span>
            <ChevronDown :size="14" />
          </button>
        </div>
        <template v-else-if="section.mentions.length">
          <template v-for="(m, j) in section.mentions" :key="m.from">
            {{ section.text.slice(section.mentions[j - 1]?.to || 0, m.from)
            }}<button
              type="button"
              class="source-link"
              :data-source="m.path"
              :data-line="m.line"
              :data-column="m.column"
              :data-end="m.end"
              :data-end-column="m.endColumn"
            >
              {{ section.text.slice(m.from, m.to) }}
            </button>
          </template>
          {{ section.text.slice(section.mentions.at(-1)!.to) }}
        </template>
        <span v-else>{{ section.text }}</span>
      </template>
    </div>
    <div class="row message-actions">
      <button v-if="prompt" title="复制消息" class="icon" @click="copy(prompt, '消息')">
        <Copy />
      </button>
      <button v-if="it.id !== 'pending'" title="编辑并重发" class="icon" @click="emit('edit')">
        <Pencil />
      </button>
    </div>
  </div>
  <div
    v-else-if="it.type === 'agentMessage' || it.type === 'plan'"
    class="answer"
    :class="{ comment: it.phase === 'commentary' }"
  >
    <article
      v-if="text"
      ref="article"
      v-html="body.html"
      class="markdown"
      :data-quotable="it.type === 'agentMessage' ? '' : undefined"
      :data-source-root="cwd"
      @mousedown.left="markdownAction"
      @click="markdownAction"
      @keydown.enter="markdownAction"
    ></article>
    <Teleport v-for="({ target, source }, i) in diagrams" :key="i" :to="target">
      <DiagramBlock :source="source" />
    </Teleport>
    <div v-if="documents.length" class="reply-documents scroll" aria-label="回复中的文档">
      <DocumentFile v-for="path in documents" :key="path" :path="path" :cwd="cwd" />
    </div>
    <ReplyActions v-if="reply && !timed" :item="it" :forking="forking" @fork="emit('fork', $event)" />
  </div>
  <template v-else-if="it.type === 'reasoning'">
    <details v-if="text" class="trace" :open="open.has(-1)" @toggle="toggle($event, -1)">
      <summary>
        <ChevronRight class="chev" /><span class="truncate">思考摘要 · {{ text }}</span>
      </summary>
      <article
        v-if="open.has(-1)"
        v-html="body.html"
        class="markdown"
        :data-source-root="cwd"
        @mousedown.left="markdownAction"
        @click="markdownAction"
        @keydown.enter="markdownAction"
      ></article>
    </details>
  </template>
</template>

<style scoped>
.sent-quote pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  border-left: 2px solid var(--accent);
}
.reply-documents {
  margin: 10px 0;
  padding-block: 3px;
  max-height: min(44vh, 410px);
  border: 1px solid var(--edge);
  border-radius: 11px;
  background: var(--surface);
}
</style>
