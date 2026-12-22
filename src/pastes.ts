import { textStats } from './textPreview'

// Draft ranges index the original JS string. Codex uses UTF-8 byte offsets.
export type PasteRange = { from: number; to: number }
export type TextElement = { byteRange: { start: number; end: number }; placeholder: string | null }

export function foldPaste(text: string) {
  if (text.length < 15) return false
  if (text.length > 2000) return true
  const { lines, characters } = textStats(text)
  return lines > 15 || characters > 1000
}

export function pasteLabel(text: string) {
  const { lines, characters } = textStats(text)
  return (
    '已粘贴文本 · ' +
    (lines > 1 ? lines.toLocaleString('zh-CN') + ' 行' : characters.toLocaleString('zh-CN') + ' 字符')
  )
}

export function validPastes(text: string, spans?: PasteRange[]) {
  let pos = 0
  if (!Array.isArray(spans)) return []
  for (const span of spans) {
    if (
      !span ||
      !Number.isInteger(span.from) ||
      !Number.isInteger(span.to) ||
      span.from < pos ||
      span.to <= span.from ||
      span.to > text.length
    )
      return []
    pos = span.to
  }
  return spans
}

export function outsidePastes(text: string, spans?: PasteRange[]) {
  let pos = 0,
    plain = ''
  for (const { from, to } of validPastes(text, spans)) {
    plain += text.slice(pos, from)
    pos = to
  }
  return plain + text.slice(pos)
}

export function pastePreview(text: string, spans?: PasteRange[]) {
  if (!spans?.length) return text
  return outsidePastes(text, spans).trim() || '已粘贴文本'
}

export function pasteElements(text: string, spans: PasteRange[], prefix: string): TextElement[] {
  const encoder = new TextEncoder()
  let bytes = encoder.encode(prefix).length
  let pos = 0
  return spans.map(({ from, to }) => {
    const value = text.slice(from, to)
    const start = bytes + encoder.encode(text.slice(pos, from)).length
    bytes = start + encoder.encode(value).length
    pos = to
    return { byteRange: { start, end: bytes }, placeholder: '[' + pasteLabel(value) + ']' }
  })
}

export function readPastes(text: string, elements?: TextElement[]): PasteRange[] {
  if (!Array.isArray(elements) || !elements.length) return []
  const bytes = new TextEncoder().encode(text)
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const ranges: PasteRange[] = []
  let pos = 0,
    chars = 0
  try {
    for (const el of elements) {
      if (!el?.placeholder?.startsWith('[已粘贴文本 · ')) continue
      const { start, end } = el.byteRange
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < pos ||
        end <= start ||
        end > bytes.length
      )
        return []
      const from = chars + decoder.decode(bytes.subarray(pos, start)).length
      chars = from + decoder.decode(bytes.subarray(start, end)).length
      ranges.push({ from, to: chars })
      pos = end
    }
  } catch {
    // Stale or malformed history metadata must never hide part of a message.
    return []
  }
  return ranges
}
