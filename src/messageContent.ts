import { nameOf, normalize, type Item } from './board'
import { imageURL } from './draft'
import { displayAnswer } from './asyncQuestions'

export function messageText(item: Item) {
  return item.text || item.summary?.join('\n') || ''
}

export function userImages(item: Item) {
  return (item.content || []).flatMap((part) => {
    const url = part.url || ''
    if (part.type === 'image' && imageURL(url)) return [{ src: url, name: '' }]
    if (part.type !== 'localImage') return []
    const local = /^\/_attachments\/[a-f0-9]{64}\.(?:png|jpe?g|gif|webp)$/.test(url)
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
export function userSections(source: string) {
  const parts: { name?: string; thread?: boolean; threadId?: string; text: string }[] = []
  const pattern = /^\[(文本附件|引用会话) "((?:[^"\\\n]|\\.)*)"\]\n([\s\S]*?)\n\[\/\1\]$/gm
  let pos = 0
  for (const match of source.matchAll(pattern)) {
    let name: string
    try {
      name = JSON.parse('"' + match[2] + '"')
    } catch {
      continue
    }
    if (match.index > pos) parts.push({ text: source.slice(pos, match.index).trimEnd() })
    const thread = match[1] === '引用会话'
    const sourceId = thread ? /^会话 ID：([\w-]{1,128})(?:\n|$)/.exec(match[3]) : null
    const text = thread ? match[3].slice(sourceId?.[0].length ?? 0).replace(/^> /gm, '') : match[3]
    parts.push({ name, thread, threadId: sourceId?.[1], text })
    pos = match.index + match[0].length
  }
  if (pos < source.length) parts.push({ text: source.slice(pos) })
  return parts
}

export function promptOnly(item: Item) {
  return userSections(userText(item))
    .filter((part) => !part.name)
    .map((part) => part.text)
    .join('\n')
    .trim()
}
