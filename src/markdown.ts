import MarkdownIt from 'markdown-it'
import { installFileRefs } from './fileRefs'

export const copyIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1"/></svg>'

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
