<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { Cpu } from 'lucide-vue-next'
import SessionOptions from './SessionOptions.vue'

const props = defineProps<{ disabled?: boolean; history?: boolean }>()
const model = defineModel<string>('model', { required: true })
const effort = defineModel<string>('effort', { required: true })
const options = ref<InstanceType<typeof SessionOptions>>()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const id = useId()
const open = ref(false)

function place() {
  if (!trigger.value || !panel.value?.matches(':popover-open')) return
  const box = trigger.value.getBoundingClientRect()
  const el = panel.value
  const above = box.top - 18
  const below = innerHeight - box.bottom - 18
  el.style.maxHeight = Math.max(0, above, below) + 'px'
  el.style.left = Math.max(10, Math.min(box.right - el.offsetWidth, innerWidth - el.offsetWidth - 10)) + 'px'
  el.style.top = (above >= below ? box.top - el.offsetHeight - 8 : box.bottom + 8) + 'px'
}
function scroll(e: Event) {
  if (e.target instanceof HTMLElement && trigger.value && e.target.contains(trigger.value)) place()
}
function cleanup() {
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', scroll, true)
}
function toggle(e: Event) {
  open.value = (e as ToggleEvent).newState === 'open'
  cleanup()
  if (open.value) {
    // A native popovertarget may flush Vue updates before the browser
    // finishes opening the panel. Measure after it enters the top layer.
    requestAnimationFrame(place)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', scroll, true)
  }
}
watch(model, () => nextTick(place))
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) panel.value?.hidePopover()
  },
)
onBeforeUnmount(cleanup)
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="session-settings"
    :title="'模型与推理强度 · ' + (options?.summary || '跟随 Codex 设置')"
    :aria-label="'模型与推理强度 · ' + (options?.summary || '跟随 Codex 设置')"
    :popovertarget="id"
    :aria-expanded="open"
    :disabled="disabled"
    aria-haspopup="dialog"
  >
    <Cpu :size="15" />
    <strong class="truncate">{{ options?.caption || '默认模型' }}</strong>
    <span v-if="options?.effortCaption">{{ options.effortCaption }}</span>
  </button>
  <div
    ref="panel"
    :id="id"
    class="session-popover scroll"
    popover="auto"
    role="dialog"
    aria-label="模型与推理强度"
    @beforetoggle="toggle"
  >
    <SessionOptions
      ref="options"
      form
      v-model:model="model"
      v-model:effort="effort"
      :history="history"
      :disabled="disabled"
    />
  </div>
</template>

<style scoped>
.session-settings {
  min-width: 0;
  max-width: 240px;
  padding: 5px 6px;
  gap: 5px;
  font-size: 12.5px;
  color: var(--normal);
}
.session-settings strong {
  font-weight: 600;
}
.session-settings svg {
  display: none;
}
@container composer-tools (max-width: 175px) {
  .session-settings svg {
    display: block;
  }
  .session-settings strong {
    display: none;
  }
}
.session-settings span {
  color: var(--muted);
  font-size: 12px;
}
.session-settings[aria-expanded='true'] {
  color: var(--accent);
  background: var(--selected);
}
.session-popover {
  position: fixed;
  inset: auto;
  margin: 0;
  width: min(322px, calc(100vw - 20px));
  padding: 4px 12px;
  background: var(--surface);
  color: var(--normal);
  border: 1px solid var(--edge);
  border-radius: var(--radius-popover);
  box-shadow:
    0 14px 45px #0003,
    0 3px 10px #0002;
}
.session-popover :deep(.form-row:first-child) {
  border-top: 0;
}
.session-popover :deep(.form-row) {
  white-space: nowrap;
}
.session-popover :deep(button.choice-trigger.form) {
  max-width: calc(100% - 93px);
  min-width: 0;
  flex-shrink: 1;
}
</style>
