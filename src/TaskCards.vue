<script setup lang="ts">
import { ref, watch } from 'vue'
import {
  CircleAlert,
  CircleCheck,
  CircleStop,
  History,
  LoaderCircle,
  MessageCircleQuestion,
  MessageSquareDashed,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-vue-next'
import { color, focus, nameOf, openTask, previewSessions, state, stateLabel } from './board'
import TaskPreview from './TaskPreview.vue'

const folded = ref(false)
const previews = ref<HTMLDivElement>()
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
  [previewSessions, focus],
  ([list, key], [previous]) => {
    if (!key && list.length <= previous.length) return
    const index = key ? list.findIndex((s) => s.key === key) : list.findIndex((s, i) => s !== previous[i])
    if (index >= 0) previews.value?.children[index]?.scrollIntoView({ block: 'nearest' })
  },
  { flush: 'post' },
)
</script>

<template>
  <section v-if="previewSessions.length" class="task-cards" :class="{ folded }" aria-label="会话预览">
    <div class="preview-heading row">
      <template v-if="!folded"
        >会话预览<span class="count">{{ previewSessions.length }}</span></template
      >
      <button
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
        v-for="s in previewSessions"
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
          @click="openTask(s)"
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
.preview-heading button {
  margin-left: auto;
}
.thumbnails {
  padding: 1px 11px 12px;
  overscroll-behavior: contain;
  overflow-anchor: none;
}
.task-card + .task-card {
  margin-top: 10px;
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
