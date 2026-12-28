import type { MarkdownIt } from 'markdown-it'
import { isDocument, relative } from './turnChanges'
import { absoluteDocument, localDocumentPath } from './documents'
import { extension, externalAllowed, methodName, ruleFor } from './fileRules'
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
  if (absoluteDocument(path)) {
    if (!localDocumentPath(path, cwd)) return
  } else if (!path || /[:*?"<>|#\x00-\x1f]/.test(path) || /(?:^|\/)(?:\.{0,2}|\.git)(?:\/|$)/i.test(path))
    return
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

// Linkify checks the part after the scheme. Only accept complete thread IDs,
// including when an address is followed by punctuation in Chinese prose.
const threadPath =
  /^\/\/threads\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\/?(?=$|[\s，。；：！？、）】》」』”’…)"'\]}>]|[.,;:!?](?=\s|$))/i

export function threadIdFromUrl(value: string) {
  if (!/^codex:/i.test(value)) return
  const path = value.slice(6)
  const match = threadPath.exec(path)
  if (match && match[0] === path) return match[1].toLowerCase()
}

export function isLinkUrl(value: string) {
  return isWebUrl(value) || !!threadIdFromUrl(value)
}

export function linksIn(text: string) {
  const links: (PasteRange & { url: string })[] = []
  const pattern = /(?<![a-z0-9_@./+-])(?:https?|codex):\/\/[^\s<>"`，。；：！？、（）【】《》「」『』“”‘’…]+/gi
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
    if (isLinkUrl(url)) links.push({ from: match.index, to: match.index + url.length, url })
  }
  return links
}

// Restore both kinds of inline reference from plain history. A URL can
// itself contain an @path. Never turn that into a local file reference.
export function mentionsIn(text: string, pastes?: PasteRange[]) {
  const links = linksIn(text).filter(({ from, to }) => !pastes?.some((p) => p.from < to && from < p.to))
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
  md.linkify.add('codex:', { validate: (text, pos) => threadPath.exec(text.slice(pos))?.[0].length ?? 0 })
  // Keep the text selectable without giving the WebView a navigable href.
  function contentLink(href: string) {
    const threadId = threadIdFromUrl(href)
    if (!threadId && !isWebUrl(href)) return
    const url = escape(href)
    const title = threadId ? '在 CodePaw 中打开会话 ' + threadId : '在默认浏览器中打开 ' + url
    return `<span role="link" tabindex="0" class="web-link" data-url="${url}" title="${title}">`
  }
  function rangeAttrs({ line, end, column, endColumn }: SourceRef) {
    return (
      ` data-line="${line || ''}" data-end="${end || ''}"` +
      ` data-column="${column || ''}" data-end-column="${endColumn || ''}"`
    )
  }
  function button(file: SourceRef) {
    return `<button type="button" class="source-link" data-source="${escape(file.path)}"${rangeAttrs(file)}>`
  }
  // A line reference is a request to inspect source. For whole files a
  // configured opener takes precedence over the usual source preview.
  function localLink(value: string, cwd: string, caption?: string): SourceRef | string | undefined {
    const source = sourceRef(value, cwd, caption)
    const path = source?.line ? source.path : localDocumentPath(value, cwd, caption !== undefined)
    if (!path) return source && !absoluteDocument(source.path) ? source : undefined
    const rule = ruleFor(path)
    const preview = !!source?.line || (!rule && knownFile(path))
    // Only project source buttons offer an automatic hover preview.
    if (source && preview && !absoluteDocument(path)) return source
    const attr = ` data-open-file="${escape(path)}"`
    if (!preview && rule?.method !== 'preview' && !externalAllowed(extension(path))) return
    // Keep incidental names like host.example out of the keyboard tab order.
    if (!rule && !preview && !isDocument(path) && caption === undefined && !path.includes('/'))
      return '<span' + attr + '>'
    const method = preview ? 'CodePaw 预览' : methodName(rule)
    const title = escape(`用${method}打开 · ${path}`)
    const mode = preview ? ' data-preview=""' : ''
    const range = source?.line ? rangeAttrs(source) : ''
    return `<span class="file-link" role="link" tabindex="0"${attr}${mode}${range} title="${title}">`
  }
  function wrapFile(file: SourceRef | string, raw: string, code?: string) {
    return typeof file === 'string'
      ? file + (code ?? escape(raw)) + '</span>'
      : button(file) + escape(raw) + '</button>'
  }
  md.renderer.rules.file_citation = (tokens, i, _, env) => {
    const path = tokens[i].content
    if (typeof env?.hasFileCard === 'function' && env.hasFileCard(path)) return ''
    // Keep an ordinary, clickable filename for unverified and out-of-project outputs.
    const name = path.split('/').pop()!
    const file = typeof env?.cwd === 'string' && localLink(encodeURIComponent(path), env.cwd, name)
    return '<p>' + (file ? wrapFile(file, name) : escape(name)) + '</p>\n'
  }
  const { code_inline, text } = md.renderer.rules
  md.renderer.rules.link_open = (tokens, i, _, env) => {
    const href = String(tokens[i].attrGet('href') || '')
    let caption = ''
    let j = i + 1
    for (; j < tokens.length && tokens[j].type !== 'link_close'; j++) caption += tokens[j].content
    // Linkify can stop at the username of a bare URL containing credentials.
    const partial = tokens[i].markup === 'linkify' && /^(?::[^\s/?#]*)?@/.test(tokens[j + 1]?.content || '')
    const link = !partial && contentLink(href)
    const start = link || (typeof env?.cwd === 'string' && localLink(href, env.cwd, caption))
    if (env) env.link = typeof start === 'object' ? 'button' : 'span'
    if (typeof start === 'object') return button(start)
    return start || '<span class="link" title="' + escape(href) + '">'
  }
  md.renderer.rules.link_close = (_tokens, _i, _opts, env) => {
    const button = env?.link === 'button'
    if (env) env.link = ''
    return button ? '</button>' : '</span>'
  }
  md.renderer.rules.code_inline = (tokens, i, options, env, self) => {
    const value = tokens[i].content
    const link = !env?.link && contentLink(value)
    if (link) return link + code_inline!(tokens, i, options, env, self) + '</span>'
    const file = !env?.link && typeof env?.cwd === 'string' && localLink(value, env.cwd)
    const code = code_inline!(tokens, i, options, env, self)
    return file ? wrapFile(file, value, code) : code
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
      if (/^(?:node|vue|react|next|nuxt)\.js$/i.test(raw)) continue
      const file = localLink(raw, env.cwd)
      if (!file) continue
      const end = match.index + match[0].length
      html += escape(value.slice(pos, end - raw.length)) + wrapFile(file, raw)
      pos = end
    }
    return html + escape(value.slice(pos))
  }
}
