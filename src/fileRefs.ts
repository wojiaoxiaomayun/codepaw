import type { MarkdownIt } from 'markdown-it'
import { isDocument, relative } from './turnChanges'
import type { PasteRange } from './pastes'

export type SourceRef = { path: string; line?: number; end?: number }
const locationSuffix =
  /(?:#L?(\d+)(?:C\d+)?(?:(?:-|–|—|~|:|,)\s*L?(\d+)(?:C\d+)?)?|:(\d+)(?:(?:-|–|—|~)(\d+)|:\d+)?|[ \t]*第\s*(\d+)(?:\s*[-–—~至]\s*(\d+))?\s*行|\s*\(line\s+(\d+)(?:,\s*col\s+\d+)?\))$/i
const sourceExt =
  /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss|sass|less|html?|xml|mdx?|rst|txt|go|rs|pyi?|rb|php|java|kt[s]?|swift|c|cc|cpp|h|hpp|cs|sh|bash|zsh|ps1|bat|cmd|jsonc?|ya?ml|toml|ini|conf|sql|graphql|dart|lua|r|scala|exs?|csv|log|diff|patch|proto|gradle|env)$/i
const namedFile =
  /^(?:dockerfile|makefile|readme|license|gemfile|go\.mod|go\.sum|\.gitignore|\.env(?:\.\w+)?)$/i

// Limit automatic detection in prose to source-like names. Explicit local links
// can point at less common extensions. Never resolve a basename by scanning a repo.
export function sourceRef(value: string, cwd: string, caption?: string): SourceRef | undefined {
  if (!cwd || !value || value.length > 4096) return
  const link = caption !== undefined
  let path = value.trim()
  if (link) {
    try {
      path = decodeURIComponent(path)
    } catch {
      return
    }
  }
  const suffix = path.match(locationSuffix)
  const label = caption?.trim().match(locationSuffix)
  const at = suffix ?? label
  if (suffix) path = path.slice(0, suffix.index)
  path = relative(path.replace(/^file:\/\/\/(?=[a-z]:\/)/i, '').replace(/^\/(?=[a-z]:\/)/i, ''), cwd)
  if (!path || /[:*?"<>|#\x00-\x1f]/.test(path) || /(?:^|\/)(?:\.{0,2}|\.git)(?:\/|$)/i.test(path)) return
  const name = path.split('/').pop()!
  if (isDocument(name) || /\.(?:png|gif|jpe?g|webp|ico|zip|gz|dll|exe|woff2?|mp[34]|webm)$/i.test(name))
    return
  if (!link && !sourceExt.test(name) && !namedFile.test(name) && !(path.includes('/') && name.includes('.')))
    return
  if (!link && !path.includes('/') && /\s/.test(path)) return
  const line = Number(at?.[1] || at?.[3] || at?.[5] || at?.[7]) || undefined
  const labelEnd = line === Number(label?.[5]) ? label?.[6] : undefined
  const end = Number(at?.[2] || at?.[4] || at?.[6] || labelEnd) || undefined
  return { path, line, end: line && end && end >= line ? end : undefined }
}

export function mentionPath(text: string): string {
  if (text.startsWith('@"')) {
    try {
      return JSON.parse(text.slice(1))
    } catch {
      return ''
    }
  }
  return text.slice(1)
}

// Codex history stores the original @path text. Restore file chips from that
// spelling, excluding email addresses, directories and literal pasted blocks.
export function mentionsIn(text: string, pastes?: PasteRange[]) {
  const matches: (PasteRange & { path: string })[] = []
  const pattern = /(?<![a-zA-Z0-9_.+@-])@(?:"(?:[^"\\\n]|\\.)+"|[^\s@",;，。；：！？、（）()<>`]+)/gu
  for (const m of text.matchAll(pattern)) {
    const path = mentionPath(m[0])
    const name = path.split('/').pop()
    const from = m.index,
      to = from + m[0].length
    if (!name || (!path.includes('/') && !sourceExt.test(name) && !namedFile.test(name))) continue
    if (pastes?.some((p) => p.from < to && from < p.to)) continue
    matches.push({ from, to, path })
  }
  return matches
}

export function installFileRefs(md: MarkdownIt) {
  const escape = md.utils.escapeHtml
  function button(file: SourceRef) {
    return (
      '<button type="button" class="source-link" data-source="' +
      escape(file.path) +
      '" data-line="' +
      (file.line || '') +
      '" data-end="' +
      (file.end || '') +
      '">'
    )
  }
  const { code_inline, text } = md.renderer.rules
  md.renderer.rules.link_open = (tokens, i, _, env) => {
    const href = String(tokens[i].attrGet('href') || '')
    let caption = ''
    for (let j = i + 1; j < tokens.length && tokens[j].type !== 'link_close'; j++)
      caption += tokens[j].content
    const file = typeof env?.cwd === 'string' && sourceRef(href, env.cwd, caption)
    if (env) env.link = file ? 'button' : 'span'
    return file ? button(file) : '<span class="link" title="' + escape(href) + '">'
  }
  md.renderer.rules.link_close = (_tokens, _i, _opts, env) => {
    const button = env?.link === 'button'
    if (env) env.link = ''
    return button ? '</button>' : '</span>'
  }
  md.renderer.rules.code_inline = (tokens, i, options, env, self) => {
    const value = tokens[i].content
    const file = typeof env?.cwd === 'string' && !env.link && sourceRef(value, env.cwd)
    return file ? button(file) + escape(value) + '</button>' : code_inline!(tokens, i, options, env, self)
  }
  md.renderer.rules.text = (tokens, i, options, env, self) => {
    const value = tokens[i].content
    if (typeof env?.cwd !== 'string' || env.link || !value.includes('.'))
      return text!(tokens, i, options, env, self)
    // Do not touch fenced code, URLs, Markdown link captions or arbitrary hosts.
    const pattern =
      /(?:^|[\s，。；：（「【"'(])((?:[a-z]:[\\/])?(?:[\w\p{L}.@+-]+[\\/])*[\w\p{L}.+-]+\.[a-z0-9]+(?:#L?\d+(?:-L?\d+)?|:\d+(?:[-:]\d+)?|\s*第\s*\d+(?:\s*[-–—~至]\s*\d+)?\s*行)?)(?=$|[\s，。；：、！？）】」"'),.;!])/giu
    let html = '',
      pos = 0
    for (const match of value.matchAll(pattern)) {
      const raw = match[1]
      const file = sourceRef(raw, env.cwd)
      if (!file || !sourceExt.test(file.path) || /^(?:node|vue|react|next|nuxt)\.js$/i.test(file.path))
        continue
      const end = match.index + match[0].length
      html += escape(value.slice(pos, end - raw.length)) + button(file) + escape(raw) + '</button>'
      pos = end
    }
    return html + escape(value.slice(pos))
  }
}
