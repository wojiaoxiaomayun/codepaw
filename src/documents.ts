import type { Token } from 'markdown-it'
import { isDocument, relative, type EditSummary } from './turnChanges'

// Script-generated documents may only be mentioned in the final answer.
// Use Markdown tokens so link captions, fenced examples and remote links
// cannot be mistaken for local output paths.
export function documentCandidates(tokens: Token[], cwd: string, edits?: EditSummary) {
  const seen = new Set(edits?.files.map((f) => f.path.toLowerCase()))
  const paths: string[] = []
  function add(value: string, link = false) {
    let path = value.trim()
    if (link) {
      try {
        path = decodeURIComponent(path.split(/[?#]/, 1)[0])
      } catch {
        return
      }
    }
    path = path.replace(/^file:\/\/\//i, '/').replace(/^\/(?=[a-z]:[\\/])/i, '')
    path = relative(path, cwd)
    if (
      !isDocument(path) ||
      /^[/\\]/.test(path) ||
      /[:*?"<>|\x00-\x1f]/.test(path) ||
      path.split('/').includes('..')
    )
      return
    const key = path.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    paths.push(path)
  }
  for (const token of tokens) {
    if (token.type !== 'inline') continue
    let linked = false
    for (const part of token.children || []) {
      if (part.type === 'link_open') {
        linked = true
        add(String(part.attrGet('href') || ''), true)
      } else if (part.type === 'link_close') linked = false
      else if (!linked && part.type === 'code_inline') add(part.content)
      else if (!linked && part.type === 'text' && /\b(?:docx?|xlsx?|pdf)\b/i.test(part.content)) {
        const names =
          /(?:^|[\s：，。、；（“「"'(])((?:[a-z]:[\\/][^<>:"|?*\r\n，。；]*?|[^\s<>:"|?*，。、；（）“”「」]+)\.(?:docx?|xlsx?|pdf))(?=$|[\s，。、；）”」"'),.;!])/gi
        for (const match of part.content.matchAll(names)) add(match[1])
      }
    }
  }
  return paths
}
