import type { Token } from 'markdown-it'
import { relative, type EditSummary } from './turnChanges'
import { extension, ruleFor } from './fileRules'

export function localDocumentPath(value: string, cwd: string, link = false) {
  let path = value.trim()
  if (!cwd || !path || path.length > 4096) return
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
    !extension(path) ||
    /[:*?"<>|\x00-\x1f]/.test(path) ||
    /(?:^|\/)(?:\.{0,2}|\.git|\.svn)(?:\/|$)/i.test(path)
  )
    return
  return path
}

// Script-generated documents may only be mentioned in the final answer.
// Use Markdown tokens so link captions, fenced examples and remote links
// cannot be mistaken for local output paths.
export function documentCandidates(tokens: Token[], cwd: string, edits?: EditSummary) {
  const seen = new Set(edits?.files.map((f) => f.path.toLowerCase()))
  const paths: string[] = []
  function add(value: string, link = false) {
    const path = localDocumentPath(value, cwd, link)
    if (!path || !ruleFor(path)) return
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
      else if (!linked && part.type === 'text' && part.content.includes('.')) {
        const names =
          /(?:^|[\s：，。、；（“「"'(])((?:[a-z]:[\\/][^<>:"|?*\r\n，。；]*?|[^\s<>:"|?*：，。、；（）“”「」]+)\.[a-z0-9][a-z0-9_+-]{0,31})(?=$|[\s，。、；）”」"'),.;!])/gi
        for (const match of part.content.matchAll(names)) add(match[1])
      }
    }
  }
  return paths
}
