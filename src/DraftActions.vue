<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { AtSign, Cable, Ellipsis, Paperclip, Slash, Sparkles, WandSparkles } from 'lucide-vue-next'
import type { Session } from './board'
import type { Draft } from './draft'
import { useContextMenu } from './contextMenu'
import McpPicker from './McpPicker.vue'
import PredictionMenu from './PredictionMenu.vue'
import PromptOptimizer from './PromptOptimizer.vue'

const props = defineProps<{
  draft: Draft
  cwd: string
  session?: Session
  intro?: boolean
  editing?: boolean
}>()
const emit = defineEmits<{
  attach: []
  insert: [token: string]
  open: []
  apply: [parts: string[]]
  predict: [text: string]
}>()
const composer = computed(() => props.intro || (props.session && !props.editing))
const bar = ref<HTMLElement>()
const divider = ref<HTMLElement>()
const details = ref<HTMLElement>()
const mcp = ref<InstanceType<typeof McpPicker>>()
const optimizer = ref<InstanceType<typeof PromptOptimizer>>()
const prediction = ref<InstanceType<typeof PredictionMenu>>()
const { menu, trigger, position, keys } = useContextMenu()
const id = useId()
const opened = ref(false)
const space = ref(Infinity)
const foldChanges = ref(false)
// Measure only the space left after the fixed controls, independent of which tools are folded.
const resize = new ResizeObserver(() => {
  const available = bar.value!.clientWidth
  foldChanges.value = available < 72
  const changes = details.value!.offsetWidth
  const gap = parseFloat(getComputedStyle(bar.value!).columnGap)
  space.value = available - (changes ? changes + gap : 0) - (divider.value!.offsetWidth ? 1 + gap : 0)
})
onMounted(() => {
  if (!composer.value) return
  resize.observe(bar.value!)
  resize.observe(details.value!)
})
onBeforeUnmount(() => resize.disconnect())
// Below the last threshold only permissions and the overflow button remain.
const fits = (icons: number, labels = 0) => space.value >= icons * 26 + labels * 56 + (icons + labels - 1) * 8
const foldWriting = computed(() => !fits(5, 2))
const foldShortcuts = computed(() => !fits(6))
const foldMcp = computed(() => !fits(4))
const foldAttach = computed(() => !fits(3))

function toggle() {
  if (menu.value?.matches(':popover-open')) return menu.value.hidePopover()
  position(0, 0, trigger.value!.getBoundingClientRect())
}
function close() {
  menu.value?.hidePopover()
  trigger.value?.focus({ preventScroll: true })
}
watch(opened, (open, _, cleanup) => {
  if (!open) return
  function dismiss(e: Event) {
    if (e.target === window || (e.target instanceof Node && e.target.contains(bar.value!)))
      menu.value?.hidePopover()
  }
  window.addEventListener('resize', dismiss)
  window.addEventListener('scroll', dismiss, true)
  cleanup(() => {
    window.removeEventListener('resize', dismiss)
    window.removeEventListener('scroll', dismiss, true)
  })
})
watch(space, () => menu.value?.hidePopover())
</script>

<template>
  <div
    ref="bar"
    class="row draft-actions"
    :class="{ 'composer-actions': composer, 'fold-writing': foldWriting }"
  >
    <slot name="access" />
    <span v-if="composer" ref="divider" class="access-divider" aria-hidden="true" />
    <button
      v-if="!foldAttach"
      class="icon add-file"
      title="添加文件或图片，也可以拖放或粘贴。文档等文件将引用本地路径"
      aria-label="添加附件"
      @click="emit('attach')"
    >
      <Paperclip />
    </button>
    <template v-if="!foldShortcuts">
      <button
        class="icon shortcut"
        title="引用文件或会话  @"
        aria-label="引用文件或会话"
        @click="emit('insert', '@')"
      >
        <AtSign />
      </button>
      <button class="icon shortcut" title="快捷命令  /" aria-label="快捷命令" @click="emit('insert', '/')">
        <Slash />
      </button>
    </template>
    <McpPicker
      v-if="!editing"
      ref="mcp"
      :draft="draft"
      :session="session"
      :overflow="foldMcp ? trigger : undefined"
    />
    <template v-if="composer">
      <PromptOptimizer
        ref="optimizer"
        :draft="draft"
        :session="session"
        :cwd="cwd"
        @open="emit('open')"
        @apply="emit('apply', $event)"
      />
      <PredictionMenu
        ref="prediction"
        :key="session?.threadId + '/' + session?.completedTurnId"
        :session="session"
        @open="emit('open')"
        @insert="emit('predict', $event)"
      />
      <button
        v-if="foldWriting"
        ref="trigger"
        type="button"
        class="icon draft-more"
        aria-label="更多输入操作"
        title="更多输入操作"
        :aria-expanded="opened"
        :popovertarget="id"
        @click.prevent="toggle"
        @keydown.down.prevent="toggle"
      >
        <Ellipsis />
      </button>
      <div
        v-if="foldWriting"
        :id="id"
        ref="menu"
        popover="auto"
        class="context-menu scroll draft-menu"
        role="group"
        aria-label="更多输入操作"
        @toggle="opened = !!menu?.matches(':popover-open')"
        @keydown="keys"
        @click.capture="close"
      >
        <slot v-if="foldChanges" name="actions" />
        <button v-if="foldAttach" @click="emit('attach')"><Paperclip />添加附件</button>
        <template v-if="foldShortcuts">
          <button @click="emit('insert', '@')"><AtSign />引用文件或会话</button>
          <button @click="emit('insert', '/')"><Slash />快捷命令</button>
        </template>
        <button v-if="foldMcp" @click="mcp?.show()">
          <Cable />MCP 服务<span class="ml">{{ mcp?.count }}</span>
        </button>
        <button
          :disabled="!!optimizer?.disabledReason"
          :title="optimizer?.disabledReason"
          @click="optimizer?.open()"
        >
          <WandSparkles />优化提示词
        </button>
        <button :disabled="!prediction?.ready" @click="prediction?.open()"><Sparkles />预测下一条消息</button>
      </div>
      <div ref="details" class="row action-details"><slot v-if="!foldChanges" name="actions" /></div>
    </template>
  </div>
</template>

<style scoped>
.draft-actions {
  flex-wrap: wrap;
  gap: 8px;
}
.draft-actions.composer-actions {
  container: composer-actions / inline-size;
  flex: 1 1 0;
  min-width: 0;
  flex-wrap: nowrap;
}
.composer-actions :deep(> .icon) {
  width: 26px;
}
.access-divider {
  height: 16px;
  width: 1px;
  flex: none;
  background: var(--edge);
}
.shortcut svg {
  width: 15px;
  height: 15px;
}
.shortcut,
.add-file {
  width: 26px;
  height: 26px;
}
.shortcut:hover,
.add-file:hover {
  color: var(--accent);
}
.draft-actions :deep(.optimize-prompt),
.draft-actions :deep(.predict-message) {
  flex: none;
  font-size: 12px;
  padding-inline: 6px;
}
.fold-writing :deep(.optimize-prompt),
.fold-writing :deep(.predict-message) {
  display: none;
}
.draft-actions :deep(.predict-message[aria-expanded='true']),
.draft-more[aria-expanded='true'] {
  color: var(--accent);
  background: var(--selected);
}
.draft-menu {
  width: min(184px, calc(100vw - 16px));
}
.draft-menu:popover-open {
  display: grid;
  gap: var(--item-gap);
}
.action-details {
  flex: none;
}
.action-details:not(:has(button)) {
  display: none;
}
@container composer-tools (max-width: 480px) {
  .action-details :deep(.changes) {
    padding-inline: 3px;
    gap: 3px;
  }
  .action-details :deep(.changes svg) {
    display: none;
  }
}
@container composer-actions (max-width: 250px) {
  .action-details :deep(.changes.large-counts span) {
    display: none;
  }
  .action-details :deep(.changes.large-counts svg) {
    display: block;
  }
}
@container composer-actions (max-width: 164px) {
  .action-details :deep(.changes span) {
    display: none;
  }
  .action-details :deep(.changes svg) {
    display: block;
  }
  .access-divider {
    display: none;
  }
}
@container composer-tools (max-width: 205px) {
  .draft-actions.composer-actions {
    gap: 4px;
  }
  .composer-actions :deep(> .icon) {
    width: 22px;
  }
}
@container composer-tools (max-width: 135px) {
  .composer-actions :deep(> .icon) {
    width: 18px;
  }
}
</style>
