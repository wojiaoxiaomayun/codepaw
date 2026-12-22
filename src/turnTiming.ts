import type { Item } from './board'

export type TurnTimes = {
  startedAt?: number | null
  completedAt?: number | null
  durationMs?: number | null
}

// Turn timestamps are Unix seconds. The duration is already in milliseconds.
// Only live turns have a local clock to fall back to.
export function recordTurnTime(
  items: Item[],
  turnId: string,
  status: string,
  times: TurnTimes,
  liveStart?: number,
) {
  if (!['completed', 'interrupted', 'failed'].includes(status)) return
  const start = times.startedAt != null ? times.startedAt * 1000 : undefined
  const end = times.completedAt != null ? times.completedAt * 1000 : undefined
  let ms = times.durationMs
  if (ms == null || ms < 0) {
    if (start != null && end != null && end >= start) ms = end - start
    else if (liveStart) ms = Math.max(0, Date.now() - liveStart)
    else return
  }
  const startedAtMs = start ?? (end != null ? end - ms : liveStart)
  const completedAtMs = end ?? (startedAtMs != null ? startedAtMs + ms : undefined)
  // A stopped turn may only have a progress note, or no assistant text at all.
  // Keep its label visible even if compact mode hides that note.
  let index = items.length
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (item.turnId !== turnId || item.type === 'userMessage') break
    if (item.type === 'agentMessage') {
      index = i
      break
    }
  }
  items.splice(index, 0, {
    type: 'turnTime',
    id: 'time-' + crypto.randomUUID(),
    turnId,
    status,
    startedAtMs,
    completedAtMs,
    durationMs: ms,
  })
  return ms
}

export function formatTurnTime(ms: number) {
  if (ms < 1000) return '不到 1秒'
  const seconds = Math.floor(ms / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return [hours && hours + '小时', minutes && minutes + '分钟', seconds % 60 && (seconds % 60) + '秒']
    .filter(Boolean)
    .join(' ')
}
