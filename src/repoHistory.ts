import type { GitFile } from './git'

export type Revision = {
  id: string
  parents?: string[]
  author: string
  time: number
  message: string
}
export type HistoryPage = {
  entries: Revision[]
  next: number
  snapshot?: string
  refs?: Record<string, string>
  head?: string
}
export type HistoryPair = { from: string; to: string }
export type HistoryChanges = { base: string; files: GitFile[] }

export const rowHeight = 40
const palette = ['var(--accent)', 'var(--green)', 'var(--blue)', 'var(--amber)', 'var(--red)']
type Track = { id: string; color: string }
type Edge = { path: string; color: string }
const x = (column: number) => 12 + column * 16
const mid = rowHeight / 2
const curve = (from: number, to: number) =>
  from === to ? 'V' + rowHeight : 'C' + from + ' 33 ' + to + ' 27 ' + to + ' ' + rowHeight

// Walk children before parents. Keep each pending parent in its lane until
// its row arrives, including when it lives on the next page.
export function historyGraph(entries: Revision[], svn: boolean, filtered: boolean, more: boolean) {
  const lanes: (Track | undefined)[] = []
  let count = 0
  function free() {
    const space = lanes.indexOf(undefined)
    return space < 0 ? lanes.length : space
  }
  const rows = entries.map((entry, i) => {
    const edges: Edge[] = []
    if (svn || filtered) {
      const color = 'var(--accent)'
      if (svn)
        edges.push({
          color,
          path: 'M12 ' + (i ? 0 : mid) + 'V' + (i + 1 < entries.length || more ? rowHeight : mid),
        })
      return { entry, edges, color, cx: x(0) }
    }
    let column = lanes.findIndex((t) => t?.id === entry.id)
    if (column < 0) column = free()
    const color = lanes[column]?.color || palette[count++ % palette.length]
    const cx = x(column)
    // At a fork the other branch can reach the shared parent first.
    // Bring it back to the left-hand lane so the main line stays straight.
    const join = entry.parents?.length ? lanes.findIndex((t) => t?.id === entry.parents![0]) : -1
    lanes.forEach((track, index) => {
      if (!track) return
      const start = 'M' + x(index) + ' 0V'
      if (index === join && join > column) {
        edges.push({ color: track.color, path: start + mid + curve(x(index), cx) })
        lanes[index] = undefined
      } else {
        edges.push({ color: track.color, path: start + (index === column ? mid : rowHeight) })
      }
    })
    lanes[column] = undefined
    for (const [index, id] of (entry.parents || []).entries()) {
      let dest = lanes.findIndex((t) => t?.id === id)
      if (dest < 0) {
        dest = index === 0 ? column : free()
        lanes[dest] = { id, color: index === 0 ? color : palette[count++ % palette.length] }
      }
      const end = x(dest)
      edges.push({
        color: index === 0 ? color : lanes[dest]!.color,
        path: 'M' + cx + ' ' + mid + curve(cx, end),
      })
    }
    return { entry, edges, color, cx }
  })
  return { rows, width: x(Math.max(lanes.length, 1) - 1) + 12 }
}

export function shortID(id: string, svn: boolean) {
  if (id === 'WORKTREE') return '工作区'
  return svn ? 'r' + id : id.slice(0, 8)
}

export function refName(ref: string) {
  return ref.replace(/^refs\/(heads|remotes|tags)\//, '')
}
