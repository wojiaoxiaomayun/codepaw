<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  CircleAlert,
  CircleCheck,
  CircleStop,
  Folders,
  History,
  LayoutGrid,
  LoaderCircle,
  MessageCircleQuestion,
  MessageSquareDashed,
  X,
} from 'lucide-vue-next'
import { color, dockStateLabel, nameOf, previewSessions, state, stateLabel, type Session } from './board'
import TaskPreview from './TaskPreview.vue'

const props = defineProps<{ groups: { path: string; list: Session[] }[]; current?: Session }>()
const emit = defineEmits<{ select: [session: Session]; close: [] }>()
const storageKey = 'codepaw.sessionOverview'
const grouped = ref(localStorage.getItem(storageKey) === 'project')
const thumbnails = ref<HTMLElement>()
const sections = computed(() => (grouped.value ? props.groups : [{ path: '', list: previewSessions.value }]))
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
  grouped,
  (value) => {
    localStorage.setItem(storageKey, value ? 'project' : 'order')
    const list = thumbnails.value!
    list.scrollTop = 0
    list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  },
  { flush: 'post' },
)
</script>

<template>
  <section class="session-overview" aria-label="会话总览">
    <div class="overview-heading row">
      <div class="row">
        会话总览<span class="count">{{ previewSessions.length }}</span>
      </div>
      <div class="segments ml" role="group" aria-label="总览排列方式">
        <button :class="{ chosen: !grouped }" :aria-pressed="!grouped" @click="grouped = false">
          <LayoutGrid />顺序预览
        </button>
        <button :class="{ chosen: grouped }" :aria-pressed="grouped" @click="grouped = true">
          <Folders />按项目分组
        </button>
      </div>
      <button class="icon" title="关闭总览" aria-label="关闭总览" @click="emit('close')"><X /></button>
    </div>
    <div ref="thumbnails" class="thumbnails scroll" :class="{ grouped }">
      <div v-for="{ path, list } in sections" :key="path" class="overview-section">
        <h3 v-if="grouped" class="project-heading row">
          <i class="dot" :style="{ color: path ? color(path) : 'var(--accent)' }" />
          <span class="truncate" :title="nameOf(path)">{{ nameOf(path) }}</span>
          <span class="count">{{ list.length }}</span>
        </h3>
        <div class="overview-grid">
          <button
            v-for="s in list"
            :key="s.key"
            class="task-link"
            :style="{ '--project': s.cwd ? color(s.cwd) : 'var(--accent)' }"
            :title="s.title + '\n' + s.cwd + ' · ' + dockStateLabel(s)"
            :aria-label="'打开会话 · ' + s.title + ' · ' + nameOf(s.cwd) + ' · ' + dockStateLabel(s)"
            :aria-current="current === s || undefined"
            @click="emit('select', s)"
          >
            <span class="row task-heading">
              <strong class="truncate">{{ s.title }}</strong>
              <span class="row task-state" :class="state(s)" aria-live="polite">
                <component
                  :is="icons[state(s)]"
                  :class="{ spin: state(s) === 'running' || state(s) === 'loading' }"
                />
                {{ stateLabel(s) }}
              </span>
            </span>
            <TaskPreview :s="s" />
            <span v-if="!grouped || s.visibility === 'minimized'" class="row task-project">
              <template v-if="!grouped">
                <i class="dot" /><span class="truncate">{{ nameOf(s.cwd) }}</span>
              </template>
              <span v-if="s.visibility === 'minimized'" class="ml">已最小化</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.session-overview {
  display: flex;
  flex-direction: column;
  min-height: 0;
  container-type: inline-size;
}
.overview-heading {
  flex: none;
  flex-wrap: wrap;
  padding: 11px 12px 10px 16px;
  font-size: 14px;
  font-weight: 550;
}
.segments {
  background: var(--surface);
  font-weight: 400;
}
@container (max-width: 392px) {
  .overview-heading {
    display: grid;
    grid-template-columns: 1fr auto;
  }
  .overview-heading .icon {
    grid-area: 1 / 2;
  }
  .segments {
    grid-column: 1 / -1;
    margin-left: 0;
    width: fit-content;
  }
}
.thumbnails {
  display: grid;
  grid-auto-rows: max-content;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  padding: 2px 12px 12px;
  overscroll-behavior: contain;
  overflow-anchor: none;
}
.thumbnails.grouped {
  scroll-padding-top: 30px;
}
.project-heading {
  position: sticky;
  top: -2px;
  z-index: 1;
  margin: 0;
  padding: 2px 4px 8px;
  background: var(--side);
  color: var(--normal);
  font-size: 13px;
  font-weight: 550;
}
.overview-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr));
  gap: 10px;
}
.task-link {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  min-width: 0;
  min-height: 108px;
  padding: 10px 11px;
  background: linear-gradient(
    145deg,
    color-mix(in srgb, var(--project) 6%, var(--surface)),
    var(--surface) 72%
  );
  border: 1px solid var(--border);
  border-radius: var(--radius-popover);
  text-align: left;
}
.task-link:hover {
  border-color: var(--project);
}
.task-link[aria-current] {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 5%, var(--surface));
}
.task-heading {
  justify-content: space-between;
}
.task-heading strong {
  font-size: 13px;
  font-weight: 550;
}
.task-state {
  gap: 4px;
  flex: none;
  font-size: 11.5px;
}
.task-state svg {
  width: 13px;
  height: 13px;
}
.task-project {
  margin-top: auto;
  color: var(--muted);
  font-size: 11.5px;
  gap: 6px;
}
.task-project .dot {
  color: var(--project);
}
</style>
