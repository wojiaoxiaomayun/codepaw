import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { callWith } from 'mygo-runtime'
import { connected, predictionDefaults, view, type Session } from './board'
import { savedSettings } from './defaults'
import { reading } from './draft'

// Only mounted conversation composers observe live completions. Predictions
// are never part of a draft, a queued message, or the saved workspace.
export function usePrediction(session: () => Session | undefined, root: Ref<HTMLElement | undefined>) {
  const suggestion = ref('')
  const composing = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined
  let observer: IntersectionObserver | undefined
  let lastTurn = ''

  function dismiss() {
    clearTimeout(timer)
    request?.abort()
    request = undefined
    suggestion.value = ''
    observer?.disconnect()
    document.removeEventListener('visibilitychange', dismiss)
  }
  const eligible = computed(() => {
    const s = session()
    return (
      savedSettings.autoPredict &&
      connected.value &&
      view.value === 'all' &&
      s?.visibility === 'open' &&
      s.loaded &&
      !composing.value &&
      !s.active &&
      !s.problem &&
      !s.prompts.length &&
      !s.queue.length &&
      !s.draft.text &&
      !s.draft.files.length &&
      !s.draft.quotes?.length &&
      !reading(s.draft)
    )
  })
  watch([eligible, predictionDefaults, () => session()?.threadId], dismiss, { flush: 'sync' })
  watch(
    () => session()?.turnTime,
    (turn) => {
      dismiss()
      const s = session()
      const el = root.value
      if (!s?.threadId || !el || turn?.status !== 'completed' || !turn.turnId || lastTurn === turn.turnId)
        return
      lastTurn = turn.turnId
      if (!eligible.value || document.hidden) return
      const threadId = s.threadId
      const turnId = turn.turnId
      document.addEventListener('visibilitychange', dismiss)
      observer ??= new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) dismiss()
      })
      observer.observe(el)
      timer = setTimeout(async () => {
        if (!eligible.value || document.hidden || s.starting || s.sending) return dismiss()
        const { model, effort } = predictionDefaults.value
        const job = (request = new AbortController())
        try {
          const text = await callWith<string>('Board.PredictMessage', [threadId, turnId, model, effort], {
            signal: job.signal,
          })
          if (job.signal.aborted) return
          request = undefined
          if (!text) return dismiss()
          suggestion.value = text
        } catch {
          if (!job.signal.aborted) dismiss()
        }
      }, 500)
    },
  )
  onBeforeUnmount(dismiss)
  return { suggestion, dismiss, composing }
}
