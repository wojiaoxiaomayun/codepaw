import { onBeforeUnmount, ref } from 'vue'

export function useContextMenu() {
  const menu = ref<HTMLDivElement>()
  const submenu = ref<HTMLDivElement>()
  const trigger = ref<HTMLButtonElement>()
  let menuScroll = 0

  function menuScrolled() {
    if (menu.value?.scrollTop !== menuScroll) closeSubmenu()
  }

  function position(x: number, y: number, anchor?: DOMRect) {
    const el = menu.value
    if (!el) return
    el.showPopover()
    const left = anchor ? anchor.right - el.offsetWidth : x + 5
    const top = anchor
      ? anchor.bottom + 6 + el.offsetHeight <= innerHeight - 8
        ? anchor.bottom + 6
        : anchor.top - el.offsetHeight - 6
      : y - 4
    place(el, left, top)
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }
  function place(el: HTMLElement, left: number, top: number) {
    el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, left)) + 'px'
    el.style.top = Math.max(8, Math.min(innerHeight - el.offsetHeight - 8, top)) + 'px'
    el.scrollTop = 0
  }
  let leaveTimer: number | undefined
  function showSubmenu(focus = false) {
    clearTimeout(leaveTimer)
    const panel = submenu.value
    const parent = menu.value
    const button = trigger.value
    if (!panel || !button || !parent?.matches(':popover-open')) return
    if (!panel.matches(':popover-open')) {
      menuScroll = parent.scrollTop
      panel.showPopover()
      const box = parent.getBoundingClientRect()
      const right = box.right + 4
      const left = right + panel.offsetWidth <= innerWidth - 8 ? right : box.left - panel.offsetWidth - 4
      place(panel, left, button.getBoundingClientRect().top - 6)
    }
    if (focus) panel.querySelector('button')?.focus()
  }
  function closeSubmenu(restoreFocus = false) {
    clearTimeout(leaveTimer)
    const panel = submenu.value
    if (!panel?.matches(':popover-open')) return
    const focused = panel.contains(document.activeElement)
    panel.hidePopover()
    if (restoreFocus || focused) trigger.value?.focus({ preventScroll: true })
  }
  function leaveSubmenu() {
    // Allow the pointer to cross the gap between the two menus.
    leaveTimer = window.setTimeout(closeSubmenu, 220)
  }
  onBeforeUnmount(() => clearTimeout(leaveTimer))

  function keys(e: KeyboardEvent) {
    const submenuOpen = submenu.value?.matches(':popover-open')
    if (submenuOpen && ['ArrowLeft', 'Escape'].includes(e.key)) {
      e.preventDefault()
      closeSubmenu(true)
      return
    }
    const panel = submenuOpen ? submenu.value : menu.value
    if (!panel || !['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    const choices = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(
      (button) => button.closest('[popover]') === panel,
    )
    const index = choices.indexOf(document.activeElement as HTMLButtonElement)
    const next = e.key === 'ArrowDown' ? index + 1 : index <= 0 ? choices.length - 1 : index - 1
    choices[next % choices.length]?.focus()
  }

  return { menu, submenu, trigger, position, showSubmenu, closeSubmenu, leaveSubmenu, menuScrolled, keys }
}
