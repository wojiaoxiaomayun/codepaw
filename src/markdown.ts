import MarkdownIt, { type MarkdownIt as MarkdownRenderer } from 'markdown-it'
import { installFileRefs } from './fileRefs'
import { openContentLink } from './threadReferences'

export function linkActivated(event: MouseEvent | KeyboardEvent, link: HTMLElement) {
  if (event.type === 'mousedown') {
    // Chromium won't start text selection on a focusable span. Restore
    // keyboard access once the native mousedown action has run.
    link.removeAttribute('tabindex')
    requestAnimationFrame(() => (link.tabIndex = 0))
    return false
  }
  if (event instanceof KeyboardEvent) {
    event.preventDefault()
    return !event.repeat
  }
  return !event.detail || window.getSelection()?.isCollapsed !== false
}

export function followMarkdownLink(event: MouseEvent | KeyboardEvent, onThread?: () => void) {
  const link = (event.target as Element).closest<HTMLElement>('.web-link')
  if (link?.dataset.url && linkActivated(event, link)) openContentLink(link.dataset.url, onThread)
}

export const copyIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1"/></svg>'

// Codex wraps generation prompts in disclosure blocks. Only emit our own
// tags. The summary stays plain text and the body uses the normal Markdown
// parser (including its escaping, file links and original table line numbers).
export function installReplyDetails(md: MarkdownRenderer) {
  md.block.ruler.before(
    'paragraph',
    'reply_details',
    (state, start, end, silent) => {
      const line = (n: number) =>
        state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]).trimEnd()
      const first = line(start)
      if (!/^<details>/i.test(first)) return false
      let header = start
      let summary = first.slice(9).trim()
      if (!summary) {
        header = state.skipEmptyLines(start + 1)
        if (header >= end) return false
        summary = line(header)
      }
      const match = /^<summary>([^<>]+)<\/summary>$/i.exec(summary)
      if (!match) return false
      let close = header + 1
      while (close < end && !/^<\/details>$/i.test(line(close))) {
        if (/^<details>/i.test(line(close))) return false
        close++
      }
      if (close === end) return false
      if (silent) return true
      const details = state.push('reply_details_open', 'details', 1)
      details.attrSet('class', 'reply-details')
      details.attrSet('data-line', String(start))
      state.push('summary_open', 'summary', 1)
      state.push('text', '', 0).content = match[1].trim()
      state.push('summary_close', 'summary', -1)
      const limit = state.lineMax
      state.lineMax = close
      state.md.block.tokenize(state, header + 1, close)
      state.lineMax = limit
      state.push('reply_details_close', 'details', -1)
      state.line = close + 1
      return true
    },
    { alt: ['paragraph'] },
  )
}

export function createMarkdown(breaks = false) {
  const md = new MarkdownIt({ html: false, linkify: true, breaks })
  // Only link explicit URLs. Project references require a cwd in the render environment.
  md.linkify.set({ fuzzyLink: false, fuzzyEmail: false }).add('//', null)
  installFileRefs(md)

  // Keep the control outside the scrollable area and the selectable table.
  // Only line offsets enter the markup, even while a reply is streaming.
  md.renderer.rules.table_open = (tokens, index) => {
    const lines = tokens[index].map
    const button = lines
      ? '<button type="button" class="icon copy-table" aria-label="复制表格" title="复制表格为 Markdown" data-from="' +
        lines[0] +
        '" data-to="' +
        lines[1] +
        '">' +
        copyIcon +
        '</button>'
      : ''
    return '<div class="md-table">' + button + '<div class="md-table-scroll scroll"><table>\n'
  }
  md.renderer.rules.table_close = () => '</table></div></div>\n'
  return md
}

// Copy the original lines so alignment markers, links and escaped pipes survive.
export async function copyTable(button: HTMLButtonElement, source: string) {
  const { from, to } = button.dataset
  const table = source
    .split(/\r\n?|\n/)
    .slice(Number(from), Number(to))
    .join('\n')
  if (!table || button.dataset.feedback) return
  try {
    await navigator.clipboard.writeText(table)
    button.dataset.feedback = '已复制'
  } catch {
    button.dataset.feedback = '复制失败'
  }
  button.setAttribute('aria-label', button.dataset.feedback)
  window.setTimeout(() => {
    delete button.dataset.feedback
    button.setAttribute('aria-label', '复制表格')
  }, 1800)
}
