import { nextTick, onBeforeUnmount, type Ref } from 'vue'

function revealTheme(button: HTMLButtonElement, light: boolean) {
  const rect = button.getBoundingClientRect()
  const x = rect.left + rect.width / 2
  const y = rect.top + rect.height / 2
  const radius = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))

  const root = document.documentElement
  root.style.setProperty('--theme-origin', `${x}px ${y}px`)
  const reveal = root.animate(
    { '--theme-reveal-radius': ['0px', `${radius}px`] },
    {
      id: 'theme-reveal',
      pseudoElement: '::view-transition-old(root)',
      duration: 450,
      fill: 'both',
      easing: 'cubic-bezier(0.25, 0.6, 0.35, 1)',
    },
  )
  const icon = button.querySelector('svg')?.animate(
    { transform: [`rotate(${light ? -90 : 90}deg)`, 'rotate(0deg)'] },
    { id: 'theme-icon', duration: 320, easing: 'ease-out' },
  )
  return () => {
    reveal.cancel()
    icon?.cancel()
    root.style.removeProperty('--theme-origin')
  }
}

export function useThemeToggle(light: Ref<boolean>) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const root = document.documentElement
  let active: { transition: ViewTransition; target: boolean; cancel?: () => void } | undefined

  function clear() {
    active?.cancel?.()
    active = undefined
    root.classList.remove('theme-capture', 'theme-revealing')
  }

  function finish() {
    if (!active) return
    light.value = active.target
    active.transition.skipTransition()
    clear()
  }

  window.addEventListener('resize', finish)
  reduced.addEventListener('change', finish)
  onBeforeUnmount(() => {
    window.removeEventListener('resize', finish)
    reduced.removeEventListener('change', finish)
    finish()
  })

  return (event: MouseEvent) => {
    const target = !(active?.target ?? light.value)
    if (active || reduced.matches || document.hidden || !document.startViewTransition) {
      finish()
      light.value = target
      return
    }

    const button = event.currentTarget as HTMLButtonElement
    const transition = document.startViewTransition(async () => {
      // A second click may have cancelled this capture before the update ran.
      if (active?.transition !== transition) return
      root.classList.add('theme-revealing', 'theme-capture')
      light.value = target
      await nextTick()
    })
    active = { transition, target }
    transition.ready.then(
      () => {
        if (active?.transition !== transition) return
        root.classList.remove('theme-capture')
        active.cancel = revealTheme(button, target)
      },
      () => {}, // Skipped transitions reject ready but still finish.
    )
    transition.finished.then(() => {
      if (active?.transition === transition) clear()
    })
  }
}
