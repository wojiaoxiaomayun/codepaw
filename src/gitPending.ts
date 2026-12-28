import { computed, shallowRef, watch } from 'vue'
import { callWith } from 'mygo-runtime'
import { isTemporary, normalize, view, type Session } from './board'
import { branchRevision } from './git'

type Pending = {
  svn?: boolean
  branch: string
  total: number
  staged: number
  unstaged: number
  conflicts: number
}

// Only mounted session panes subscribe. A project has one timer and one
// in-flight status check even when it is open in several tiles.
const projects = new Map<string, ReturnType<typeof track>>()

// Opening a picker can discover an external commit or edit before the next
// poll. Refresh the shared file counts only when the badge is out of date.
export function checkGitBadge(cwd: string, current: string, dirty: boolean) {
  const project = projects.get(normalize(cwd))
  if (!project) return
  const counts = project.counts.value
  if (counts && (current !== counts.branch || dirty !== !!counts.total)) project.refresh()
}

function track(cwd: string) {
  const counts = shallowRef<Pending>()
  let timer = 0
  let job: AbortController | undefined
  let requested = false

  function refresh() {
    clearTimeout(timer)
    if (document.hidden) return
    if (job) requested = true
    else timer = window.setTimeout(read, 250)
  }

  async function read() {
    if (document.hidden) return
    const current = (job = new AbortController())
    try {
      const next = await callWith<Pending>('Board.GitPending', [cwd], { signal: current.signal })
      counts.value = next?.branch ? next : undefined
    } catch {
      // Git is optional. Missing repositories and unavailable paths have no badge.
      counts.value = undefined
    } finally {
      job = undefined
      if (!current.signal.aborted && !document.hidden) {
        timer = window.setTimeout(read, requested ? 250 : 15000)
      }
      requested = false
    }
  }

  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', refresh)
  refresh()
  return {
    counts,
    refs: 0,
    refresh,
    dispose() {
      clearTimeout(timer)
      job?.abort()
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    },
  }
}

export function useGitPending(session: () => Session) {
  const project = shallowRef<ReturnType<typeof track>>()
  watch(
    () => (view.value === 'all' ? session().cwd : ''),
    (cwd, _, cleanup) => {
      project.value = undefined
      if (!cwd || isTemporary(cwd)) return
      const key = normalize(cwd)
      const entry = projects.get(key) ?? track(cwd)
      projects.set(key, entry)
      project.value = entry
      entry.refs++
      cleanup(() => {
        if (--entry.refs) return
        entry.dispose()
        projects.delete(key)
      })
    },
    { immediate: true },
  )
  watch([() => session().editCard?.edits, () => session().turnTime, branchRevision], () =>
    project.value?.refresh(),
  )
  return computed(() => {
    const counts = project.value?.counts.value
    if (!counts) return
    const { branch, total, unstaged, staged, conflicts, svn } = counts
    const summary = `${branch} · ${total ? `${total} 个文件未提交` : '工作区干净'}`
    const lines = [summary]
    if (total && !svn) lines.push(`待暂存 ${unstaged} · 已暂存待提交 ${staged}`)
    if (conflicts) lines.push(`待解决冲突 ${conflicts}`)
    if (total < unstaged + staged + conflicts) lines.push('部分暂存的文件在总数中只计一次')
    lines.push(svn ? '点击打开项目 SVN' : '点击打开项目 Git')
    return { svn, branch, total, conflicts, summary, title: lines.join('\n') }
  })
}
