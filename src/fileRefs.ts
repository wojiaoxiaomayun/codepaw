import type { MarkdownIt } from 'markdown-it'
import { isDocument, relative } from './turnChanges'
import { localDocumentPath } from './documents'
import type { PasteRange } from './pastes'

export type SourceRange = { line: number; column: number; end: number; endColumn: number }
export type SourceRef = { path: string } & Partial<SourceRange>

export const isPreviewImage = (path: string) => /\.(?:png|jpe?g|gif|webp|svg)$/i.test(path)
export const isMarkdown = (path: string) => /\.(?:md|markdown|mdown|mkd|mdx)$/i.test(path)

// Resolve the exact draft before opening the preview. A modal can unmount
// the originating picker, and several panes can share the same project.
export type InsertRange = (selection: SourceRange) => boolean
export const previewInputs = new WeakMap<HTMLElement, (anchor: HTMLElement) => InsertRange | undefined>()

export function rangeSuffix(file: Partial<SourceRange>) {
  return file.line && file.column && file.end && file.endColumn
    ? ':' + file.line + ':' + file.column + '-' + file.end + ':' + file.endColumn
    : file.line
      ? ':' + file.line + (file.end ? '-' + file.end : '')
      : ''
}
export function fileToken(path: string, range?: SourceRange) {
  return '@' + (/[\s"]/.test(path) ? JSON.stringify(path) : path) + (range ? rangeSuffix(range) : '')
}

function splitRange(value: string): SourceRef {
  const match = /:(\d+):(\d+)-(\d+):(\d+)$/.exec(value)
  if (!match) return { path: value }
  const [line, column, end, endColumn] = match.slice(1).map(Number)
  return { path: value.slice(0, match.index), line, column, end, endColumn }
}
const locationSuffix =
  /(?:#L?(\d+)(?:C\d+)?(?:(?:-|–|—|~|:|,)\s*L?(\d+)(?:C\d+)?)?|:(\d+)(?:(?:-|–|—|~)(\d+)|:\d+)?|[ \t]*第\s*(\d+)(?:\s*[-–—~至]\s*(\d+))?\s*行|\s*\(line\s+(\d+)(?:,\s*col\s+\d+)?\))$/i
const sourceExt =
  /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss|sass|less|html?|xml|mdx?|rst|txt|go|rs|pyi?|rb|php|java|kt[s]?|swift|c|cc|cpp|h|hpp|cs|sh|bash|zsh|ps1|bat|cmd|jsonc?|ya?ml|toml|ini|conf|sql|graphql|dart|lua|r|scala|exs?|csv|log|diff|patch|proto|gradle|env)$/i
const namedFile =
  /^(?:dockerfile|makefile|readme|license|gemfile|go\.mod|go\.sum|\.gitignore|\.env(?:\.\w+)?)$/i

function knownFile(path: string) {
  return sourceExt.test(path) || isMarkdown(path) || isPreviewImage(path)
}

// Limit automatic detection in prose to known file types. Explicit local links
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
  const range = splitRange(path)
  path = range.path
  const suffix = path.match(locationSuffix)
  const label = caption?.trim().match(locationSuffix)
  const at = suffix ?? label
  if (suffix) path = path.slice(0, suffix.index)
  path = relative(path.replace(/^file:\/\/\/(?=[a-z]:\/)/i, '').replace(/^\/(?=[a-z]:\/)/i, ''), cwd)
  if (!path || /[:*?"<>|#\x00-\x1f]/.test(path) || /(?:^|\/)(?:\.{0,2}|\.git)(?:\/|$)/i.test(path)) return
  const name = path.split('/').pop()!
  if (isDocument(name) || /\.(?:ico|zip|gz|dll|exe|woff2?|mp[34]|webm)$/i.test(name)) return
  if (!link && !knownFile(name) && !namedFile.test(name) && !(path.includes('/') && name.includes('.')))
    return
  if (!link && !path.includes('/') && /\s/.test(path)) return
  if (range.line) return { ...range, path }
  const line = Number(at?.[1] || at?.[3] || at?.[5] || at?.[7]) || undefined
  const labelEnd = line === Number(label?.[5]) ? label?.[6] : undefined
  const end = Number(at?.[2] || at?.[4] || at?.[6] || labelEnd) || undefined
  return { path, line, end: line && end && end >= line ? end : undefined }
}

export function mentionRef(text: string): SourceRef {
  const file = splitRange(text.slice(1))
  const at = !file.line && file.path.match(/(?:#L?(\d+)(?:-L?(\d+))?|:(\d+)(?:-(\d+))?)$/i)
  if (at) {
    file.path = file.path.slice(0, at.index)
    file.line = Number(at[1] || at[3]) || undefined
    file.end = Number(at[2] || at[4]) || undefined
  }
  if (file.path.startsWith('"')) {
    try {
      file.path = JSON.parse(file.path)
    } catch {
      return { path: '' }
    }
  }
  return file
}

// Only pass explicit HTTP(S) addresses without credentials to the desktop bridge.
export function isWebUrl(value: string) {
  return (
    /^https?:\/\/[^/?#]/i.test(value) &&
    !/[\s\\"\x00-\x1f]/.test(value) &&
    !/^https?:\/\/[^/?#]*@/i.test(value) &&
    URL.canParse(value)
  )
}

export function webLinksIn(text: string) {
  const links: (PasteRange & { url: string })[] = []
  const pattern = /(?<![a-z0-9_@./+-])https?:\/\/[^\s<>"`，。；：！？、（）【】《》「」『』“”‘’…]+/gi
  for (const match of text.matchAll(pattern)) {
    // Leave prose punctuation and enclosing brackets in the original text.
    // Balanced parentheses in e.g. Wikipedia paths belong to the address.
    const candidate = match[0]
    let end = candidate.length
    const pairs = ['()', '[]', '{}']
    const excess = new Map<string, number>()
    while (end > 0) {
      const last = candidate[end - 1]
      if (!/[.,;:!?']/.test(last)) {
        const pair = pairs.find((p) => p[1] === last)
        if (!pair) break
        const extra = excess.get(last) ?? candidate.split(last).length - candidate.split(pair[0]).length
        if (extra <= 0) break
        excess.set(last, extra - 1)
      }
      end--
    }
    const url = candidate.slice(0, end)
    if (isWebUrl(url)) links.push({ from: match.index, to: match.index + url.length, url })
  }
  return links
}

// Restore both kinds of inline reference from plain history. A URL can
// itself contain an @path. Never turn that into a local file reference.
export function mentionsIn(text: string, pastes?: PasteRange[]) {
  const links = webLinksIn(text).filter(({ from, to }) => !pastes?.some((p) => p.from < to && from < p.to))
  const matches: (PasteRange & (SourceRef | { url: string }))[] = [...links]
  const pattern =
    /(?<![a-zA-Z0-9_.+@-])@(?:"(?:[^"\\\n]|\\.)+"(?::\d+:\d+-\d+:\d+|:\d+(?:-\d+)?|#L?\d+(?:-L?\d+)?)?|[^\s@",;，。；：！？、（）()<>`]+)/gu
  for (const m of text.matchAll(pattern)) {
    const file = mentionRef(m[0])
    const path = file.path.replaceAll('\\', '/')
    const name = path.split('/').pop()
    const from = m.index,
      to = from + m[0].length
    // Explicit @ references include dotfiles and extensions outside the
    // narrower list used to detect source files in ordinary Markdown.
    if (!name || name === '.' || name === '..') continue
    if (
      !path.includes('/') &&
      !/\.[^.]+$/.test(name) &&
      !namedFile.test(name) &&
      !m[0].startsWith('@"') &&
      !file.line
    )
      continue
    if (pastes?.some((p) => p.from < to && from < p.to)) continue
    if (links.some((p) => p.from < to && from < p.to)) continue
    matches.push({ from, to, ...file, path })
  }
  return matches.sort((a, b) => a.from - b.from)
}

export function installFileRefs(md: MarkdownIt) {
  const escape = md.utils.escapeHtml
  // Keep the text selectable without giving the WebView a navigable href.
  // The desktop bridge validates the URL again before opening.
  function webLink(href: string) {
    if (!isWebUrl(href)) return
    const url = escape(href)
    return (
      '<span role="link" tabindex="0" class="web-link" data-url="' +
      url +
      '" title="在默认浏览器中打开 ' +
      url +
      '">'
    )
  }
  function button(file: SourceRef) {
    return (
      '<button type="button" class="source-link" data-source="' +
      escape(file.path) +
      '" data-line="' +
      (file.line || '') +
      '" data-end="' +
      (file.end || '') +
      '" data-column="' +
      (file.column || '') +
      '" data-end-column="' +
      (file.endColumn || '') +
      '">'
    )
  }
  const { code_inline, text } = md.renderer.rules
  md.renderer.rules.link_open = (tokens, i, _, env) => {
    const href = String(tokens[i].attrGet('href') || '')
    let caption = ''
    let j = i + 1
    for (; j < tokens.length && tokens[j].type !== 'link_close'; j++) caption += tokens[j].content
    // Linkify can stop at the username of a bare URL containing credentials.
    const partial = tokens[i].markup === 'linkify' && /^(?::[^\s/?#]*)?@/.test(tokens[j + 1]?.content || '')
    const web = !partial && webLink(href)
    const file = !web && typeof env?.cwd === 'string' && sourceRef(href, env.cwd, caption)
    if (env) env.link = file ? 'button' : 'span'
    const path =
      !web && !file && !!env?.reply && typeof env.cwd === 'string' && localDocumentPath(href, env.cwd, true)
    const attr = path ? ' data-open-file="' + escape(path) + '"' : ''
    return web || (file ? button(file) : '<span class="link"' + attr + ' title="' + escape(href) + '">')
  }
  md.renderer.rules.link_close = (_tokens, _i, _opts, env) => {
    const button = env?.link === 'button'
    if (env) env.link = ''
    return button ? '</button>' : '</span>'
  }
  md.renderer.rules.code_inline = (tokens, i, options, env, self) => {
    const value = tokens[i].content
    const web = !env?.link && webLink(value)
    if (web) return web + code_inline!(tokens, i, options, env, self) + '</span>'
    const file = typeof env?.cwd === 'string' && !env.link && sourceRef(value, env.cwd)
    if (file) return button(file) + escape(value) + '</button>'
    const path = !!env?.reply && !env.link && typeof env.cwd === 'string' && localDocumentPath(value, env.cwd)
    const code = code_inline!(tokens, i, options, env, self)
    return path ? '<span data-open-file="' + escape(path) + '">' + code + '</span>' : code
  }
  md.renderer.rules.text = (tokens, i, options, env, self) => {
    const value = tokens[i].content
    if (typeof env?.cwd !== 'string' || env.link || !value.includes('.'))
      return text!(tokens, i, options, env, self)
    // Do not touch fenced code, URLs, Markdown link captions or arbitrary hosts.
    const pattern =
      /(?:^|[\s，。；：（「【"'(])((?:[a-z]:[\\/])?(?:[\w\p{L}.@+-]+[\\/])*[\w\p{L}.+-]+\.[a-z0-9]+(?:#L?\d+(?:-L?\d+)?|:\d+(?::\d+-\d+:\d+|[-:]\d+)?|\s*第\s*\d+(?:\s*[-–—~至]\s*\d+)?\s*行)?)(?=$|[\s，。；：、！？）】」"'),.;!])/giu
    let html = '',
      pos = 0
    for (const match of value.matchAll(pattern)) {
      const raw = match[1]
      const file = sourceRef(raw, env.cwd)
      if (/^(?:node|vue|react|next|nuxt)\.js$/i.test(raw)) continue
      let rendered: string
      if (file && knownFile(file.path)) {
        rendered = button(file) + escape(raw) + '</button>'
      } else {
        const path = env.reply ? localDocumentPath(raw, env.cwd) : undefined
        if (!path) continue
        rendered = '<span data-open-file="' + escape(path) + '">' + escape(raw) + '</span>'
      }
      const end = match.index + match[0].length
      html += escape(value.slice(pos, end - raw.length)) + rendered
      pos = end
    }
    return html + escape(value.slice(pos))
  }
}
