<script lang="ts">
import MarkdownIt from 'markdown-it'
import { installFileRefs } from './fileRefs'
import { documentImagePath, readImage } from './previewFiles'

const md = new MarkdownIt({ html: false, linkify: true })
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false }).add('//', null)
// Reuse web links without enabling nested project previews in this panel.
installFileRefs(md)
md.renderer.rules.image = (tokens, i, _, env) => {
  const token = tokens[i]
  const path =
    typeof env?.path === 'string'
      ? documentImagePath(env.path, String(token.attrGet('src') || ''))
      : undefined
  const alt = md.utils.escapeHtml(token.content || path?.split('/').pop() || '图片')
  return path
    ? '<img data-picture="' + md.utils.escapeHtml(path) + '" alt="' + alt + '">'
    : '<span class="subtle">[' + alt + ']</span>'
}
</script>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { openBrowser } from './board'
import FileTools from './FileTools.vue'

const props = defineProps<{ cwd: string; path: string; source: string; full: boolean }>()
const html = md.render(props.source, { path: props.path })
const body = ref<HTMLElement>()
const tools = ref<InstanceType<typeof FileTools>>()
const query = ref('')
const total = ref(0)
const active = ref(0)
defineExpose({ keys: (event: KeyboardEvent) => tools.value?.keys(event) })

function follow(event: MouseEvent | KeyboardEvent) {
  const link = (event.target as Element).closest<HTMLElement>('.web-link')
  if (
    !link?.dataset.url ||
    (event instanceof KeyboardEvent ? event.repeat : !window.getSelection()?.isCollapsed)
  )
    return
  event.preventDefault()
  void openBrowser(link.dataset.url)
}

// Keep local file data out of the generated HTML. Read only visible images,
// including those revealed by scrolling inside the hover card.
let observer: IntersectionObserver | undefined
onMounted(() => {
  const root = body.value!
  const pictures = new Map<string, Promise<string>>()
  const queue = new Set<HTMLImageElement>()
  let loading = 0
  // A single paragraph can contain many large images. Limit simultaneous
  // bridge calls and skip those scrolled out of view before they start.
  async function load(img: HTMLImageElement) {
    loading++
    queue.delete(img)
    observer?.unobserve(img)
    const path = img.dataset.picture!
    try {
      if (!pictures.has(path))
        pictures.set(
          path,
          readImage(props.cwd, path).then((image) => image.src),
        )
      const src = await pictures.get(path)!
      if (img.isConnected) img.src = src
    } catch {
      img.alt += ' · 无法读取'
    } finally {
      loading--
      drain()
    }
  }
  function drain() {
    if (!root.isConnected) return
    for (const img of queue) {
      if (loading >= 2) break
      void load(img)
    }
  }
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const img = entry.target as HTMLImageElement
        if (entry.isIntersecting) queue.add(img)
        else queue.delete(img)
      }
      drain()
    },
    { root },
  )
  for (const img of root.querySelectorAll<HTMLImageElement>('img[data-picture]')) {
    img.addEventListener(
      'error',
      () => {
        img.alt += ' · 无法解码'
        img.removeAttribute('src')
      },
      { once: true },
    )
    observer.observe(img)
  }
})

// Search visible text across inline Markdown tags without changing the DOM,
// selections, or the source coordinates used by the code view.
const hits: number[] = []
function ranges(positions: number[]) {
  const walker = document.createTreeWalker(body.value!, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode() as Text
  let offset = 0
  function point(index: number, start = false): [Text, number] {
    while (start ? index >= offset + node.length : index > offset + node.length) {
      offset += node.length
      node = walker.nextNode() as Text
    }
    return [node, index - offset]
  }
  return positions.map((start) => {
    const range = new Range()
    range.setStart(...point(start, true))
    range.setEnd(...point(start + query.value.length))
    return range
  })
}
function step(delta: number) {
  if (!total.value) return
  active.value = (active.value + delta + total.value) % total.value
  const [current] = ranges([hits[active.value]])
  CSS.highlights.set('document-current', new Highlight(current))
  const box = body.value!
  const rect = current.getBoundingClientRect()
  const viewport = box.getBoundingClientRect()
  if (rect.top < viewport.top || rect.bottom > viewport.bottom)
    box.scrollTop += rect.top - viewport.top - viewport.height / 3
  const parent = current.startContainer.parentElement?.closest('pre, table')
  if (parent) {
    const bounds = parent.getBoundingClientRect()
    if (rect.left < bounds.left || rect.right > bounds.right)
      parent.scrollLeft += rect.left - bounds.left - bounds.width / 3
  }
}
function clear() {
  CSS.highlights.delete('document-match')
  CSS.highlights.delete('document-current')
}
watch(query, (text) => {
  clear()
  hits.length = active.value = total.value = 0
  if (!text) return
  const re = new RegExp(text.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'), 'gi')
  const content = body.value!.textContent || ''
  for (const m of content.matchAll(re)) hits.push(m.index)
  total.value = hits.length
  if (hits.length <= 1000) CSS.highlights.set('document-match', new Highlight(...ranges(hits)))
  step(0)
})
onUnmounted(() => {
  observer?.disconnect()
  clear()
})
</script>

<template>
  <FileTools v-if="full" ref="tools" v-model="query" :total="total" :active="active" @step="step" />
  <article
    ref="body"
    class="document-body markdown scroll"
    :class="{ wide: full }"
    aria-label="Markdown 预览"
    tabindex="0"
    @click="follow"
    @keydown.enter="follow"
    @contextmenu.prevent.stop
    v-html="html"
  />
</template>

<style scoped>
.document-body {
  flex: 1;
  min-height: 0;
  overflow-wrap: anywhere;
  user-select: text;
  padding: 16px 20px;
  outline: none;
  color: var(--normal);
  background: var(--surface);
}
.wide {
  padding: 28px max(32px, (100% - 800px) / 2);
  font-size: 15px;
}
.document-body :deep(:is(h1, h2, h3, h4, h5, h6)) {
  color: var(--text);
  line-height: 1.45;
  margin: 1.3em 0 0.55em;
  letter-spacing: normal;
}
.document-body :deep(h1) {
  font-size: 1.65em;
}
.document-body :deep(h2) {
  font-size: 1.35em;
}
.document-body :deep(:first-child) {
  margin-top: 0;
}
.document-body :deep(img) {
  max-width: 100%;
  height: auto;
  vertical-align: middle;
}
.document-body :deep(th) {
  background: var(--raised);
}
.document-body :deep(:is(table, pre)) {
  margin-block: 14px;
}
.document-body :deep(::highlight(document-match)) {
  color: var(--text);
  background-color: color-mix(in srgb, var(--amber) 38%, transparent);
}
.document-body :deep(::highlight(document-current)) {
  background-color: var(--amber);
  color: var(--bg);
}
</style>
