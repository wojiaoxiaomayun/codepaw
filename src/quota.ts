import { computed, reactive, ref } from 'vue'

type Usage = {
  usedPercent: number
  windowDurationMins?: number | null
  resetsAt?: number | null
}
type Snapshot = {
  limitId?: string | null
  limitName?: string | null
  planType?: string | null
  primary?: Usage | null
  secondary?: Usage | null
  credits?: { balance?: string | null; unlimited: boolean; hasCredits: boolean } | null
}
type Response = {
  rateLimits?: Snapshot
  rateLimitsByLimitId?: Record<string, Snapshot> | null
  rateLimitResetCredits?: { availableCount: number } | null
}

function period(mins: number | null | undefined, fallback: string) {
  if (!mins || mins < 0) return fallback
  if (mins === 10080) return '每周'
  if (mins % 1440 === 0) return mins / 1440 + ' 天'
  if (mins % 60 === 0) return mins / 60 + ' 小时'
  return mins + ' 分钟'
}

function windows(bucket: Snapshot) {
  return [bucket.primary, bucket.secondary].flatMap((w, index) => {
    if (!w || !Number.isFinite(w.usedPercent)) return []
    const remaining = Math.min(100, Math.max(0, 100 - w.usedPercent))
    return [
      {
        label: period(w.windowDurationMins, index ? '次要额度' : '主要额度'),
        remaining,
        reset: w.resetsAt && w.resetsAt > 0 ? w.resetsAt * 1000 : 0,
      },
    ]
  })
}

// Notifications can omit metadata and whole windows. Only full reads replace
// the set of buckets. The legacy snapshot usually duplicates the codex bucket.
function merge(map: Map<string, Snapshot>, snapshot: Snapshot, id = snapshot.limitId || 'codex') {
  const patch = Object.fromEntries(Object.entries(snapshot).filter(([, v]) => v != null))
  map.set(id, { ...map.get(id), ...patch })
}

export function createQuota(read: () => Promise<Response>) {
  const buckets = ref(new Map<string, Snapshot>())
  const resets = ref<number>()
  const loading = ref(false)
  const error = ref('')
  const updatedAt = ref(0)
  const lastAttempt = ref(0)
  let inFlight: Snapshot[] | undefined

  const groups = computed(() =>
    [...buckets.value]
      .map(([id, item]) => ({
        id,
        name: item.limitName || (id === 'codex' ? 'Codex' : id),
        windows: windows(item),
      }))
      .filter((g) => g.windows.length)
      .sort((a, b) => Number(b.id === 'codex') - Number(a.id === 'codex')),
  )
  const main = computed(() => buckets.value.get('codex') ?? buckets.value.values().next().value)
  const plan = computed(() => {
    const name = main.value?.planType
    if (!name || name === 'unknown') return ''
    return name === 'prolite'
      ? 'Pro Lite'
      : name === 'promax'
        ? 'Pro Max'
        : name
            .split('_')
            .map((part) => part[0]?.toUpperCase() + part.slice(1))
            .join(' ')
  })
  const credits = computed(() => {
    const c = main.value?.credits
    if (!c) return ''
    if (c.unlimited) return '不限量'
    return c.balance || (c.hasCredits ? '可用' : '')
  })
  const nextReset = computed(() =>
    Math.min(
      ...groups.value.flatMap((g) => g.windows.map((w) => w.reset).filter((t) => t > lastAttempt.value)),
    ),
  )

  function clear() {
    inFlight = undefined
    loading.value = false
    buckets.value.clear()
    resets.value = undefined
    error.value = ''
    updatedAt.value = lastAttempt.value = 0
  }

  function update(snapshot: Snapshot) {
    if (!snapshot) return
    merge(buckets.value, snapshot)
    inFlight?.push(snapshot)
    updatedAt.value = Date.now()
  }

  async function refresh() {
    if (loading.value) return
    loading.value = true
    lastAttempt.value = Date.now()
    const duringRead: Snapshot[] = []
    inFlight = duringRead
    try {
      const result = await read()
      if (inFlight !== duringRead) return
      const next = new Map<string, Snapshot>()
      if (result.rateLimits) merge(next, result.rateLimits)
      for (const [key, item] of Object.entries(result.rateLimitsByLimitId || {})) {
        if (item) merge(next, item, item.limitId || key)
      }
      // A live update may arrive before an earlier read completes.
      for (const patch of duringRead) merge(next, patch)
      buckets.value = next
      resets.value = result.rateLimitResetCredits?.availableCount
      updatedAt.value = Date.now()
      error.value = ''
    } catch (e) {
      if (inFlight !== duringRead) return
      const reason = e instanceof Error ? e.message : String(e)
      error.value = /not supported|not available for|api.?key|requires.*chatgpt/i.test(reason)
        ? '当前登录方式不支持查询 Codex 额度。'
        : /not logged in|not authenticated|unauthorized|sign in/i.test(reason)
          ? '请先在 Codex 登录，再刷新额度。'
          : '暂时无法读取额度，请稍后重试。'
    } finally {
      if (inFlight === duringRead) {
        loading.value = false
        inFlight = undefined
      }
    }
  }

  function refreshIfDue(open = false) {
    const now = Date.now()
    if (now - lastAttempt.value >= (open ? 60000 : 300000) || now >= nextReset.value + 1000) {
      void refresh()
    }
  }

  return reactive({
    groups,
    plan,
    credits,
    resets,
    loading,
    updatedAt,
    error,
    clear,
    update,
    refresh,
    refreshIfDue,
  })
}
