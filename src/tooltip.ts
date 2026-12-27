// One top-layer tooltip for the entire WebView, including modal dialogs and menus.
const tip = document.createElement('div')
tip.popover = 'manual'
tip.className = 'app-tooltip'
tip.setAttribute('role', 'tooltip')
let anchor: HTMLElement | undefined
let pinned = false
let timer: number | undefined
let title = ''
let addedLabel = false
const resize = new ResizeObserver(position)
const changes = new MutationObserver(hide)

function hide() {
  clearTimeout(timer)
  if (!anchor) return
  resize.disconnect()
  changes.disconnect()
  if (pinned) anchor.setAttribute('aria-pressed', 'false')
  if (title && anchor.getAttribute('title') === '') anchor.title = title
  if (addedLabel && anchor.getAttribute('aria-label') === title) anchor.removeAttribute('aria-label')
  tip.remove()
  anchor = undefined
  pinned = addedLabel = false
  title = ''
}

function position() {
  if (!anchor || !anchor.getClientRects().length) return hide()
  const rect = anchor.getBoundingClientRect()
  const bounds = anchor.closest('[role="tabpanel"], dialog[open]')?.getBoundingClientRect()
  const fits = bounds && bounds.width >= tip.offsetWidth + 16
  const left = fits ? Math.max(0, bounds.left) : 0
  const right = fits ? Math.min(innerWidth, bounds.right) : innerWidth
  const x = rect.left + (rect.width - tip.offsetWidth) / 2
  const y = rect.top >= tip.offsetHeight + 16 ? rect.top - tip.offsetHeight - 8 : rect.bottom + 8
  tip.style.left = Math.max(left + 8, Math.min(x, right - tip.offsetWidth - 8)) + 'px'
  tip.style.top = Math.max(8, Math.min(y, innerHeight - tip.offsetHeight - 8)) + 'px'
}

function show(el: HTMLElement, pin = false) {
  hide()
  const overflow = el.dataset.overflowTip
  if (overflow && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return
  const message = overflow || el.dataset.tooltip || el.title
  const host = el.closest('dialog[open], .app')
  if (!host || !message || !el.getClientRects().length) return
  anchor = el
  pinned = pin
  if (pin) el.setAttribute('aria-pressed', 'true')
  // Suppress the WebView's second, native popup. Keep icon-only buttons named
  // and restore only attributes we own, never overwrite a newer Vue binding.
  if (el.title) {
    title = el.title
    if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby') && !el.textContent?.trim()) {
      el.setAttribute('aria-label', title)
      addedLabel = true
    }
    el.title = ''
  }
  tip.textContent = message
  tip.classList.toggle('code-tip', el.matches('code.command'))
  host.append(tip)
  tip.showPopover()
  resize.observe(el)
  changes.observe(el, { attributeFilter: ['title', 'data-tooltip', 'data-overflow-tip', 'disabled'] })
  position()
}

export function toggleHint(el: HTMLElement) {
  if (anchor === el && pinned) hide()
  else show(el, true)
}

function target(node: EventTarget | null) {
  return node instanceof Element
    ? node.closest<HTMLElement>('[data-tooltip], [data-overflow-tip], [title]')
    : null
}

export function installTooltips() {
  document.addEventListener(
    'pointerover',
    (event) => {
      if (pinned || event.buttons || event.pointerType === 'touch') return
      if (event.target === tip || event.target === anchor) {
        clearTimeout(timer)
        return
      }
      const el = target(event.target)
      if (!el || el === anchor || el === target(event.relatedTarget)) return
      hide()
      timer = window.setTimeout(() => {
        if (el.matches(':hover')) show(el)
      }, el.dataset.tooltip ? 130 : 300)
    },
    true,
  )
  document.addEventListener(
    'pointerout',
    (event) => {
      if (pinned || (event.target !== tip && target(event.target) === target(event.relatedTarget))) return
      if (anchor && tip.classList.contains('code-tip')) {
        clearTimeout(timer)
        timer = window.setTimeout(hide, 180)
      } else hide()
    },
    true,
  )
  document.addEventListener('focusin', (event) => {
    const el = target(event.target)
    if (!el?.matches(':focus-visible') || el === anchor) return
    // Focus can move while a native popover is opening or returning focus.
    // Wait until it finishes before requesting another top-layer element.
    hide()
    timer = window.setTimeout(() => {
      if (el.matches(':focus-visible')) show(el)
    }, 100)
  })
  document.addEventListener('focusout', hide)
  document.addEventListener(
    'beforetoggle',
    (event) => {
      if (event.target !== tip) hide()
    },
    true,
  )
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target !== tip && (!anchor?.dataset.tooltip || target(event.target) !== anchor)) hide()
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (event) => {
      if (pinned && (event.key === 'Enter' || event.key === ' ')) return
      if (event.key === 'Escape' && anchor?.dataset.tooltip) {
        event.stopPropagation()
        event.preventDefault()
      }
      hide()
    },
    true,
  )
  window.addEventListener('blur', hide)
  window.addEventListener('resize', hide)
  window.addEventListener(
    'scroll',
    (event) => {
      // A streaming pane may scroll while another control is hovered.
      // Pending tooltips check hover or keyboard focus after scrolling settles.
      if (!anchor || event.target === tip) return
      if (event.target instanceof Element && !event.target.contains(anchor)) return
      hide()
    },
    true,
  )
}
