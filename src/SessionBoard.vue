<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Folder, Plus } from 'lucide-vue-next'
import { color, groupSessions, nameOf, type Session } from './board'
import { animatePaneLayout } from './paneMotion'
import Pane from './Pane.vue'

// Keep the last board mounted offscreen during short trips. Passing its
// layout as props isolates it from the destination page's project filters.
const props = defineProps<{
  panes: Session[]
  grouped: boolean
  columns: boolean
  compact: boolean
  solo: boolean
}>()
const emit = defineEmits<{
  new: [cwd: string]
  temporary: [session: Session]
  project: [session: Session, path: string]
  actions: [event: MouseEvent, session: Session]
}>()
const groupedByProject = computed(() => props.grouped && props.panes.length > 1)
const groups = computed(() =>
  groupedByProject.value ? groupSessions(props.panes) : [{ path: '', list: props.panes }],
)
const workspace = ref<HTMLElement>()
watch([groups, () => props.columns], () => {
  if (workspace.value?.isConnected) animatePaneLayout(workspace.value)
})
function grid(n: number) {
  const cols = n === 1 ? 1 : n <= 4 ? (n === 3 && props.columns ? 3 : 2) : n <= 9 ? 3 : 4
  return {
    '--cols': cols,
    '--rows': Math.ceil(n / cols),
    '--composer-rows': n > cols || groups.value.length > 1 ? 1 : 2,
  }
}
</script>

<template>
  <div v-if="panes.length" ref="workspace" class="workspace scroll" :class="{ grouped: groupedByProject }">
    <section v-for="group in groups" :key="group.path" class="group">
      <div v-if="groupedByProject" class="group-title row">
        <Folder :size="16" :style="{ color: color(group.path) }" />{{ nameOf(group.path) }}
        <span class="count">{{ group.list.length }}</span>
        <button class="icon" title="新建会话" @click="emit('new', group.path)"><Plus /></button>
      </div>
      <div :class="['grid', { trio: group.list.length === 3 && !columns }]" :style="grid(group.list.length)">
        <Pane
          v-for="s in group.list"
          :key="s.key"
          :s="s"
          :solo="solo"
          :compact="compact"
          :can-zoom="panes.length > 1 || solo"
          @new="emit('new', s.cwd)"
          @temporary="emit('temporary', s)"
          @project="emit('project', s, $event)"
          @actions="emit('actions', $event, s)"
        />
      </div>
    </section>
  </div>
  <div v-else class="start scroll"><slot /></div>
</template>
