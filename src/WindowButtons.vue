<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Copy, Minus, Square, X } from 'lucide-vue-next'
import { currentWindow } from 'mygo-runtime'
import { savedSettings } from './defaults'

const maximized = ref(false)
async function syncState() {
  maximized.value = await currentWindow.isMaximized()
}
async function toggle() {
  await currentWindow.toggleMaximize()
  await syncState()
}
// Dragging or double-clicking the title bar also changes the window state.
onMounted(() => {
  void syncState()
  window.addEventListener('resize', syncState)
})
onBeforeUnmount(() => window.removeEventListener('resize', syncState))
</script>

<template>
  <div class="window-buttons row" role="group" aria-label="窗口控制">
    <button title="最小化" aria-label="最小化" @click="currentWindow.minimize()"><Minus /></button>
    <button
      :title="maximized ? '还原' : '最大化'"
      :aria-label="maximized ? '还原' : '最大化'"
      @click="toggle"
    >
      <Copy v-if="maximized" class="restore" />
      <Square v-else />
    </button>
    <button
      :title="savedSettings.closeToTray ? '收起到系统托盘' : '关闭窗口'"
      aria-label="关闭窗口"
      class="close-window"
      @click="currentWindow.close()"
    >
      <X />
    </button>
  </div>
</template>

<style scoped>
.window-buttons {
  position: absolute;
  right: 8px;
  gap: var(--item-gap);
}
button {
  width: 36px;
  height: 30px;
  color: var(--normal);
}
svg {
  width: 15px;
  height: 15px;
}
.restore {
  transform: scaleX(-1);
}
.close-window:not(:disabled):hover {
  background: #c42b1c;
  color: white;
}
</style>
