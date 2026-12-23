import { nextTick } from 'vue'

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
const timing = { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', id: 'pane-layout' }

function measure(workspace: HTMLElement) {
  const viewport = workspace.getBoundingClientRect()
  const panes = new Map<string, { el: HTMLElement; rect: DOMRect }>()
  for (const el of workspace.querySelectorAll<HTMLElement>('.grid > .pane')) {
    const rect = el.getBoundingClientRect()
    if (rect.bottom > viewport.top && rect.top < viewport.bottom) panes.set(el.id, { el, rect })
  }
  return panes
}

// The grid commits its final size in one render. Scaling the pane itself would
// also scale the row heights measured by MessageStream's virtual list.
export async function animatePaneLayout(workspace: HTMLElement) {
  if (reduced.matches) return
  const before = measure(workspace)
  for (const { el } of before.values()) {
    for (const animation of el.getAnimations()) {
      if (animation.id === timing.id) animation.cancel()
    }
  }
  await nextTick()
  if (!workspace.isConnected || reduced.matches) return
  for (const [id, { el, rect }] of measure(workspace)) {
    const from = before.get(id)?.rect
    if (!from) continue
    const dx = from.left - rect.left
    const dy = from.top - rect.top
    if (Math.abs(from.width - rect.width) < 1 && Math.abs(from.height - rect.height) < 1) {
      if (dx || dy) el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], timing)
      continue
    }

    // Reveal a maximized session from its previous tile, including bottom/right tiles.
    const edges = [dy, rect.right - from.right, rect.bottom - from.bottom, dx]
    if (edges.every((edge) => edge >= 0)) {
      const inset = edges.map((edge) => edge + 'px').join(' ')
      el.animate([{ clipPath: `inset(${inset} round 17px)` }, { clipPath: 'inset(0 round 17px)' }], timing)
    } else {
      el.animate([{ opacity: 0.55 }, { opacity: 1 }], { ...timing, duration: 180 })
    }
  }
}
