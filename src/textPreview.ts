// Keep the original draft/message intact. Only short excerpts are mounted in
// collapsed bubbles, even for a single very long line with no whitespace.
export function textStats(text: string) {
  let lines = 1
  let characters = 0
  let end = 0
  for (const char of text) {
    characters++
    if (char === '\n') lines++
    if (lines <= 4 && characters <= 220) end += char.length
  }
  return {
    lines,
    characters,
    excerpt: text.slice(0, end).trimEnd() + '…',
    label: lines.toLocaleString('zh-CN') + ' 行 · ' + characters.toLocaleString('zh-CN') + ' 字符',
  }
}

export function longText(text: string) {
  const stats = textStats(text)
  if (stats.lines > 8 || stats.characters > 400) return stats
}

export function shortLabel(text: string) {
  if (text.length <= 400) return text
  return text.slice(0, 400).replace(/[\uD800-\uDBFF]$/, '') + '…'
}
