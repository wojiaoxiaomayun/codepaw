import type { MarkdownIt, Token } from 'markdown-it'
import { relative, type EditSummary } from './turnChanges'
import { extension, ruleFor } from './fileRules'

const drive = /^[a-z]:\//i

export function absoluteDocument(path: string) {
  return drive.test(path)
}

export function localDocumentPath(value: string, cwd: string, link = false) {
  let path = value.trim()
  if (!path || path.length > 4096) return
  if (link) {
    try {
      path = decodeURIComponent(path.split(/[?#]/, 1)[0])
    } catch {
      return
    }
  }
  path = path.replaceAll('\\', '/').replace(/^file:\/\/\/(?=[a-z]:\/)/i, '').replace(/^\/(?=[a-z]:\/)/i, '')
  if (path.startsWith('/') || (!cwd && !absoluteDocument(path))) return
  path = relative(path, cwd)
  const name = path.replace(drive, '')
  if (
    !extension(name) ||
    /[:*?"<>|\x00-\x1f]/.test(name) ||
    /(?:^|\/)(?:\.{0,2}|\.git|\.svn)(?:\/|$)|[ .]\//i.test(name)
  )
    return
  return path
}

// Only resolve an absolute target on deliberate activation. Start at the
// volume root so the native document checks inspect every parent for links.
export function replyFileLocation(cwd: string, path: string) {
  return absoluteDocument(path) ? { cwd: path.slice(0, 3), path: path.slice(3) } : { cwd, path }
}

// A standalone Codex output directive describes a file, not a paragraph.
// Parse at block level so fenced examples and the source lines of tables survive.
export function installFileCitations(md: MarkdownIt) {
  md.block.ruler.before(
    'paragraph',
    'file_citation',
    (state, start, end, silent) => {
      const pos = state.bMarks[start] + state.tShift[start]
      if (!state.env?.agent || typeof state.env.cwd !== 'string') return false
      if (!state.src.startsWith(':codex-file-citation{', pos)) return false
      const source = state.src.slice(pos, Math.min(state.eMarks[end - 1], pos + 8192))
      const match =
        /^:codex-file-citation\{((?:\s*[\w-]+\s*=\s*"[^"\n]*")+)\s*\}[ \t]*(?=\n|$)/.exec(source)
      if (!match) return false
      const attrs = new Map(
        Array.from(match[1].matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g), (m) => [m[1], m[2]]),
      )
      if (attrs.has('purpose') && attrs.get('purpose') !== 'output') return false
      const path = localDocumentPath((attrs.get('path') || '').replaceAll('\\\\', '\\'), state.env.cwd)
      if (!path) return false
      if (silent) return true
      const token = state.push('file_citation', '', 0)
      token.content = path
      state.line = start + match[0].split('\n').length
      token.map = [start, state.line]
      return true
    },
    { alt: ['paragraph'] },
  )
}

// Script-generated documents may only be mentioned in the final answer.
// Use Markdown tokens so link captions, fenced examples and remote links
// cannot be mistaken for local output paths.
export function documentCandidates(tokens: Token[], cwd: string, edits?: EditSummary) {
  const seen = new Set(edits?.files.map((f) => f.path.toLowerCase()))
  const paths: string[] = []
  function add(value: string, link = false) {
    const path = localDocumentPath(value, cwd, link)
    // Do not probe files outside the conversation's project during rendering.
    if (!path || absoluteDocument(path) || !ruleFor(path)) return
    const key = path.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    paths.push(path)
  }
  for (const token of tokens) {
    if (token.type === 'file_citation') add(token.content)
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
