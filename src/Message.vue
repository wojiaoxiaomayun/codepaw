<script lang="ts">
import MarkdownIt from 'markdown-it'
const md = new MarkdownIt({ html: false, linkify: false, breaks: true })
md.disable(['image', 'autolink'])
// Keep conversation content from navigating the privileged desktop webview.
md.renderer.rules.link_open = (tokens, idx) =>
  '<span class="link" title="' + md.utils.escapeHtml(String(tokens[idx].attrGet('href') || '')) + '">'
md.renderer.rules.link_close = () => '</span>'
// Keep the renderer responsible for escaping all code and language hints.
// The static button is outside <pre>, so copying captures just the source.
for (const rule of ['fence', 'code_block'] as const) {
  const render = md.renderer.rules[rule]!
  md.renderer.rules[rule] = (tokens, idx, options, env, self) => {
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
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  ArrowUpRight,
  ChevronRight,
  Copy,
  FileCode2,
  ImageOff,
  MessageSquare,
  GitFork,
  Pencil,
} from 'lucide-vue-next'
import { toast, type Item } from './board'
import { preview } from './draft'
import { userImages, userSections, userText } from './messageContent'
import { openReference } from './threadReferences'
import TurnEdits from './TurnEdits.vue'
const props = defineProps<{ item: Item; forking?: boolean; reply: boolean }>()
const emit = defineEmits<{ review: [path: string]; edit: []; fork: [turnId: string] }>()
const it = computed(() => props.item)
const failed = ref(new Set<string>())
const images = computed(() => userImages(it.value))
const sections = computed(() => userSections(userText(it.value)))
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
const text = computed(() => it.value.text || it.value.summary?.join('\n') || '')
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
const body = computed(() => md.render(markdownSource.value, { reply: props.reply }))
function copyCode(event: MouseEvent) {
  const button = (event.target as Element).closest('.copy-code')
  const block = button?.parentElement?.querySelector('pre code')
  if (block) void copy(block.textContent || '', '代码')
}
async function copy(value: string, kind: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast('已复制' + kind)
  } catch {
    toast('无法访问剪贴板，请手动复制')
  }
}
</script>
<template>
  <TurnEdits
    v-if="it.edits"
    :edits="it.edits"
    :undo="it.undo"
    :expanded="open.has(-2)"
    @toggle="open.has(-2) ? open.delete(-2) : open.add(-2)"
    @review="emit('review', $event)"
  />
  <div v-else-if="it.type === 'userMessage'" class="user-entry">
    <div class="user-message">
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
          :class="{ 'sent-thread': section.thread }"
          :open="open.has(i)"
          @toggle="toggle($event, i)"
        >
          <summary class="row">
            <MessageSquare v-if="section.thread" class="accent" :size="14" /><FileCode2 v-else :size="14" />
            <span class="truncate" :title="section.name"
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
          <pre v-if="section.threadId && !section.text">会话 ID：{{ section.threadId }}</pre>
          <pre v-else>{{ section.text }}</pre>
        </details>
        <span v-else>{{ section.text }}</span>
      </template>
    </div>
    <div class="row message-actions">
      <button v-if="userText(it)" title="复制消息" class="icon" @click="copy(userText(it), '消息')">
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
    <article v-if="text" v-html="body" class="markdown" @click="copyCode"></article>
    <div v-if="text && reply" class="row message-actions">
      <button title="复制回复" class="icon copy" @click="copy(text, '回复')"><Copy /></button>
      <button
        v-if="it.turnId"
        :disabled="forking"
        title="从此回复新建分支"
        class="icon"
        @click="emit('fork', it.turnId)"
      >
        <GitFork />
      </button>
    </div>
  </div>
  <template v-else-if="it.type === 'reasoning'">
    <details v-if="text" class="trace" :open="open.has(-1)" @toggle="toggle($event, -1)">
      <summary>
        <ChevronRight class="chev" /><span class="truncate">思考摘要 · {{ text }}</span>
      </summary>
      <article v-if="open.has(-1)" v-html="body" class="markdown"></article>
    </details>
  </template>
</template>
