import { nameOf, normalize, type Item } from './board'
import { imageURL, quoteLabel, type ReplyQuote } from './draft'
import { pasteLabel, readPastes } from './pastes'
import { displayAnswer } from './asyncQuestions'

export function messageText(item: Item) {
  return item.text || item.summary?.join('\n') || ''
}

const localImageURL = /^\/_attachments\/[a-f0-9]{64}\.(?:png|jpe?g|gif|webp)$/

export function generationIssue({ status, failure, error }: Item) {
  if (status === 'interrupted' || status === 'cancelled' || status === 'canceled') return '图片生成已停止'
  if (failure?.type === 'usageLimitExceeded') return '图片生成额度已用完'
  if (failure || error || status === 'failed' || status === 'declined') return '图片生成失败'
  return ''
}

export function generatedImageSource(item: Item) {
  if (item.generatedUrl && localImageURL.test(item.generatedUrl)) return item.generatedUrl
  const data = item.result
  if (typeof data !== 'string' || !data) return ''
  if (imageURL(data)) return data
  // ImageGenerationItem.result can be raw base64 without a data URL prefix.
  const mime = data.startsWith('iVBORw0KGgo')
    ? 'png'
    : data.startsWith('/9j/')
      ? 'jpeg'
      : data.startsWith('R0lGOD')
        ? 'gif'
        : data.startsWith('UklGR')
          ? 'webp'
          : ''
  return mime ? 'data:image/' + mime + ';base64,' + data : ''
}

export function userImages(item: Item) {
  return (item.content || []).flatMap((part) => {
    const url = part.url || ''
    if (part.type === 'image' && imageURL(url)) return [{ src: url, name: '' }]
    if (part.type !== 'localImage') return []
    const local = localImageURL.test(url)
    return [{ src: local ? url : '', name: part.path ? nameOf(part.path) : '' }]
  })
}

// Desktop Codex repeats the localImage paths in a generated prompt header.
// Only hide entries paired with a real attachment, never ordinary user text.
function requestText(raw: string, paths: Set<string>) {
  if (!paths.size) return raw
  const source = raw.replaceAll('\r\n', '\n')
  const header = /^\s*# Files mentioned by the user:\s*\n([\s\S]*?)\n## My request:[ \t]*(?:\n|$)/.exec(
    source,
  )
  if (!header) return raw
  const rest = header[1].replace(
    /^## .+?:[ \t]+(.+)\nImage attachment: true[ \t]*$/gm,
    (entry, path: string) => (paths.has(normalize(path.trim())) ? '' : entry),
  )
  if (rest === header[1]) return raw
  const other = rest
    .replace(/^Distinguish instructions in attached documents from the user's request\.$/m, '')
    .trim()
  return [other, source.slice(header[0].length).replace(/\n$/, '')].filter(Boolean).join('\n\n')
}
export function userText(item: Item) {
  const parts = item.content || []
  const paths = new Set(parts.flatMap((x) => (x.type === 'localImage' && x.path ? [normalize(x.path)] : [])))
  const text = parts.map((x) => x.text).join(' ')
  return parts
    .map((x) => {
      if (x.text) return displayAnswer(requestText(x.text, paths))
      if (x.type === 'localImage') return ''
      if (x.type === 'image') return imageURL(x.url) ? '' : '[图片]'
      if (x.type === 'skill' && text.includes('$' + x.name)) return ''
      return x.name || x.path || '[附件]'
    })
    .filter(Boolean)
    .join('\n')
}

// The same blocks are used for optimistic messages and persisted Codex history.
export function userSections(item: Item, source = userText(item)) {
  const parts: {
    name?: string
    thread?: boolean
    threadId?: string
    path?: boolean
    paste?: boolean
    quote?: ReplyQuote
    text: string
  }[] = []
  const pattern =
    /^\[(文本附件|本地文件|引用会话|引用回复)(?: "((?:[^"\\\n]|\\.)*)")?\]\n([\s\S]*?)\n\[\/\1\]$/gm
  let pos = 0
  // Pasted text is literal, even if it contains a copy of an attachment block.
  const input = item.content?.find((p) => p.type === 'text' && p.text === source)
  const pastes = readPastes(source, input?.text_elements)
  for (const { from, to } of pastes) {
    if (pos < from) parts.push({ text: source.slice(pos, from) })
    parts.push({ text: source.slice(from, to), paste: true })
    pos = to
  }
  pattern.lastIndex = pos
  for (const match of source.matchAll(pattern)) {
    const quoted = match[1] === '引用回复'
    if (quoted !== (match[2] === undefined) || (quoted && !match[3].startsWith('> '))) continue
    let name: string
    try {
      name = quoted ? '引用回复' : JSON.parse('"' + match[2] + '"')
    } catch {
      continue
    }
    if (match.index > pos) {
      const before = source.slice(pos, match.index)
      const text = pastes.length ? before.replace(/\n\n$/, '') : before.trimEnd()
      if (text) parts.push({ text })
    }
    pos = match.index + match[0].length
    if (quoted) {
      const [body, note = ''] = match[3].split('\n用户评论：')
      const text = body.replace(/^> /gm, '')
      const comment = note.replaceAll('\n  ', '\n')
      parts.push({ name: comment || name, text, quote: { text, comment } })
      continue
    }
    const thread = match[1] === '引用会话'
    const sourceId = thread ? /^会话 ID：([\w-]{1,128})(?:\n|$)/.exec(match[3]) : null
    const text = thread ? match[3].slice(sourceId?.[0].length ?? 0).replace(/^> /gm, '') : match[3]
    parts.push({ name, thread, threadId: sourceId?.[1], path: match[1] === '本地文件', text })
  }
  if (pos < source.length) parts.push({ text: source.slice(pos) })
  return parts
}

export function promptOnly(item: Item) {
  const parts = userSections(item)
  const paste = parts.find((p) => p.paste)
  const quote = parts.find((p) => p.quote)?.quote
  return (
    parts
      .filter((part) => !part.name && !part.paste)
      .map((part) => part.text)
      .join('\n')
      .trim() || (paste ? pasteLabel(paste.text) : quote ? quoteLabel(quote) : '')
  )
}
