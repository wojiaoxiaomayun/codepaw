<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  CircleAlert,
  CircleCheck,
  CircleStop,
  Dock,
  History,
  LoaderCircle,
  MessageCircleQuestion,
  MessageSquareDashed,
  PanelRightClose,
  PanelRightOpen,
  X,
} from 'lucide-vue-next'
import { color, focus, nameOf, openTask, previewSessions, state, stateLabel, type Session } from './board'
import TaskPreview from './TaskPreview.vue'

const props = defineProps<{ overview?: Session[] }>()
const emit = defineEmits<{ dock: []; close: [] }>()
const cards = computed(() => props.overview ?? previewSessions.value)
const folded = ref(false)
const previews = ref<HTMLDivElement>()
function select(s: Session) {
  if (props.overview) emit('close')
  openTask(s)
}
const icons = {
  idle: MessageSquareDashed,
  stored: History,
  loading: LoaderCircle,
  running: LoaderCircle,
  waiting: MessageCircleQuestion,
  failed: CircleAlert,
  interrupted: CircleStop,
  done: CircleCheck,
}

watch(
  [cards, focus],
  ([list, key], [previous]) => {
    if (!key && list.length <= previous.length) return
    const index = key ? list.findIndex((s) => s.key === key) : list.findIndex((s, i) => s !== previous[i])
    if (index >= 0) previews.value?.children[index]?.scrollIntoView({ block: 'nearest' })
  },
  { flush: 'post' },
)
</script>

<template>
  <section v-if="cards.length" class="task-cards" :class="{ folded, overview }" aria-label="会话预览">
    <div class="preview-heading row">
      <template v-if="!folded">
        {{ overview ? '会话概览' : '会话预览' }}<span class="count">{{ cards.length }}</span>
      </template>
      <button v-if="overview" class="icon ml" title="关闭概览" aria-label="关闭概览" @click="emit('close')">
        <X />
      </button>
      <button
        v-if="!overview && !folded"
        class="icon ml"
        title="切换到右侧 Dock"
        aria-label="切换到右侧 Dock"
        @click="emit('dock')"
      >
        <Dock class="dock-icon" />
      </button>
      <button
        v-if="!overview"
        class="icon"
        :title="folded ? '展开会话预览' : '收起会话预览'"
        :aria-expanded="!folded"
        @click="folded = !folded"
      >
        <PanelRightOpen v-if="folded" /><PanelRightClose v-else />
      </button>
    </div>
    <div ref="previews" class="thumbnails scroll">
      <div
        v-for="s in cards"
        :key="s.key"
        class="task-card"
        :class="{ selected: focus === s.key }"
        :style="{ '--project': s.cwd ? color(s.cwd) : 'var(--accent)' }"
      >
        <button
          class="task-link"
          :title="s.title + '\n' + s.cwd + ' · ' + stateLabel(s)"
          :aria-label="'打开会话 · ' + s.title + ' · ' + stateLabel(s)"
          :aria-current="focus === s.key || undefined"
          @click="select(s)"
        >
          <template v-if="!folded">
            <strong class="truncate">{{ s.title }}</strong>
            <TaskPreview :s="s" />
          </template>
          <span class="row task-meta">
            <span class="task-state" :class="state(s)" aria-live="polite">
              <component
                :is="icons[state(s)]"
                :class="{ spin: state(s) === 'running' || state(s) === 'loading' }"
              />
              <span v-if="!folded">{{ stateLabel(s) }}</span>
            </span>
            <span v-if="!folded" class="truncate">{{ nameOf(s.cwd) }}</span>
          </span>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.task-cards {
  grid-area: previews;
  width: clamp(158px, 15vw, 230px);
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--side);
  border-left: 1px solid var(--border);
}
.preview-heading {
  flex: none;
  padding: 10px 10px 8px 15px;
  color: var(--normal);
  font-size: 13px;
  font-weight: 550;
}
.dock-icon {
  rotate: -90deg;
}
.task-cards.overview {
  width: 100%;
  max-height: inherit;
  border: none;
  animation: none;
}
.overview .thumbnails {
  grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr));
}
.overview .task-card {
  min-width: 0;
}
.overview .task-link {
  height: 100%;
  min-height: 116px;
}
.overview .task-meta {
  margin-top: auto;
}
@media (max-width: 1200px) {
  .preview-heading {
    gap: var(--item-gap);
    padding-inline: 7px;
    white-space: nowrap;
  }
  .preview-heading .count {
    padding-inline: 4px;
  }
}
.thumbnails {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: max-content;
  gap: 10px;
  padding: 1px 11px 12px;
  overscroll-behavior: contain;
  overflow-anchor: none;
}
.task-card .task-link {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: 100%;
  gap: 9px;
  background: linear-gradient(
    145deg,
    color-mix(in srgb, var(--project) 7%, var(--surface)),
    var(--surface) 72%
  );
  border: 1px solid var(--border);
  border-radius: var(--radius-popover);
  padding: 10px 11px 9px;
  text-align: left;
  transition: border-color 0.15s;
}
.task-card .task-link:hover {
  border-color: var(--project);
}
.task-link strong::before {
  content: '';
  display: inline-block;
  margin-right: 7px;
  vertical-align: 0.1em;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--project);
}
.task-card.selected .task-link {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 5%, var(--surface));
}
.task-link:focus-visible {
  outline-offset: -2px;
}
.task-link strong {
  font-size: 13px;
  font-weight: 550;
}
.task-meta {
  justify-content: space-between;
  color: var(--muted);
  font-size: 11.5px;
}
.task-state {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.task-state svg {
  width: 13px;
  height: 13px;
}
.folded {
  width: 48px;
}
.folded .preview-heading {
  padding-inline: 0;
}
.folded .preview-heading button {
  margin-inline: auto;
}
.folded .thumbnails {
  padding-inline: 6px;
}
.folded .task-link {
  padding: 9px 0;
  align-items: center;
}
.folded .task-state svg {
  width: 16px;
  height: 16px;
}
@media (max-width: 1050px) {
  .thumbnails {
    padding-inline: 7px;
  }
  .task-card .task-link {
    padding-inline: 8px;
  }
}
</style>
