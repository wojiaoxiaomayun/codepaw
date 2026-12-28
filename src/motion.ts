import { onBeforeUnmount, ref, watch } from 'vue'
import type { Preferences } from './defaults'

export const motionEnabled = ref(true)

// Resolve once for the whole window, including popovers and canvas effects.
export function useInterfaceMotion(mode: () => Preferences['motionMode']) {
  const system = window.matchMedia('(prefers-reduced-motion: reduce)')
  const root = document.documentElement
  function apply() {
    const choice = mode()
    const state = choice === 'off' ? 'off' : choice === 'system' && system.matches ? 'reduced' : 'on'
    if (root.dataset.motion === state) return
    root.dataset.motion = state
    motionEnabled.value = state === 'on'
    if (!motionEnabled.value) {
      for (const animation of document.getAnimations()) {
        if (animation.id === 'pane-layout' || animation.id === 'image-fade') animation.cancel()
      }
    }
  }
  watch(mode, apply, { immediate: true, flush: 'sync' })
  system.addEventListener('change', apply)
  onBeforeUnmount(() => {
    system.removeEventListener('change', apply)
    delete root.dataset.motion
  })
}
