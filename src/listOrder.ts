import { nextTick, ref } from 'vue'

// Keep drag state local to each list, including lists in different panes.
export function useListOrder(
  type: string,
  items: () => readonly { id: string }[],
  move: (from: number, to: number) => void,
  onDrag?: () => void,
) {
  const dragging = ref('')
  const marker = ref<{ index: number; after: boolean }>()
  function drag(e: DragEvent, id: string) {
    if (!e.dataTransfer) return
    onDrag?.()
    dragging.value = id
    e.dataTransfer.setData(type, id)
    e.dataTransfer.effectAllowed = 'move'
  }
  function hover(e: DragEvent, index: number) {
    if (!dragging.value || !e.dataTransfer) return
    e.stopPropagation()
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const offset = e.clientY - box.top - box.height / 2
    const from = items().findIndex((c) => c.id === dragging.value)
    if (from < 0 || index < 0) {
      marker.value = undefined
      return
    }
    const after = Math.abs(offset) < 1 ? from < index : offset > 0
    const gap = index + Number(after)
    marker.value = gap === from || gap === from + 1 ? undefined : { index, after }
  }
  function end() {
    dragging.value = ''
    marker.value = undefined
  }
  function drop(e: DragEvent) {
    if (!dragging.value) return
    e.stopPropagation()
    e.preventDefault()
    const at = marker.value
    if (at && e.dataTransfer?.getData(type) === dragging.value) {
      const from = items().findIndex((c) => c.id === dragging.value)
      const gap = at.index + Number(at.after)
      move(from, gap > from ? gap - 1 : gap)
    }
    end()
  }
  function step(e: KeyboardEvent, index: number, by: number) {
    const button = e.currentTarget as HTMLElement
    move(index, index + by)
    nextTick(() => button.focus())
  }
  return { dragging, marker, drag, hover, drop, end, step }
}
