<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, Eye, Settings2, RefreshCw } from 'lucide-vue-next'
import type { Session } from './board'
import type { Draft } from './draft'
import { avatarOf, roles } from './roles'
import { changedRole, choice, liveRole, manageRoles, queuedRole, reviewRole, setRole } from './roleTurns'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import RoleAvatar from './RoleAvatar.vue'

const props = defineProps<{ draft: Draft; session?: Session; queued?: boolean }>()
const selected = computed(() => (props.queued || !props.session ? props.draft.role : props.session.role))
const current = computed(() => liveRole(selected.value))
const stale = computed(() => props.queued && selected.value && changedRole(selected.value))
const upcoming = computed(
  () => !props.queued && props.session?.active && props.session.activeRole?.id !== selected.value?.id,
)
const caption = computed(() => {
  const r = selected.value
  let label = !r
    ? '默认角色'
    : !current.value
      ? r.name + ' · 已失效'
      : props.queued
        ? r.name + ' · ' + r.revision.slice(0, 8)
        : current.value.name
  if (current.value?.archived) label += ' · 已归档'
  if (stale.value) label += ' · 已更新'
  if (upcoming.value) label = '下一条使用 ' + label
  return label
})
const options = computed(() => {
  const opts: Choice[] = [
    { value: '', label: '默认角色', hint: current.value ? '停止带入角色，已发内容仍在历史中' : '' },
  ]
  for (const r of roles.value) {
    if (!r.archived || r.id === selected.value?.id)
      opts.push({
        value: 'role/' + r.id,
        label: r.name,
        hint: r.summary,
        tag: r.archived ? '已归档' : undefined,
      })
  }
  if (current.value) {
    if (stale.value) opts.push({ value: 'refresh', label: '使用新版', icon: RefreshCw })
    opts.push({ value: 'preview', label: stale.value ? '核对新版' : '预览本轮内容', icon: Eye })
  }
  if (!props.queued) opts.push({ value: 'manage', label: '管理角色', icon: Settings2 })
  return opts
})
function bot(value: string) {
  const r = roles.value.find((r) => 'role/' + r.id === value)
  return r && avatarOf(r)
}
function select(value: string) {
  const { session, draft, queued } = props
  if (value === 'manage') return manageRoles(draft, session)
  if (value === 'preview' && current.value) return reviewRole(current.value, draft, session)
  const r = value === 'refresh' ? current.value : roles.value.find((r) => 'role/' + r.id === value)
  if (queued) draft.role = queuedRole(r, draft)
  else if (session) setRole(session, r)
  else draft.role = r ? choice(r) : null
}
</script>
<template>
  <ChoiceMenu
    kind="role"
    form
    :label="queued ? '队列角色' : '会话角色'"
    :caption="caption"
    :trigger-class="queued ? 'role-select queued-role' : 'role-select'"
    :options="options"
    :value="selected ? 'role/' + selected.id : ''"
    @change="select"
  >
    <RoleAvatar :avatar="selected ? avatarOf(current || selected) : 'default'" :size="queued ? 20 : 24" />
    <span class="truncate">{{ caption }}</span><ChevronDown :size="12" />
    <template #leading="{ option }">
      <component v-if="option.icon" :is="option.icon" class="choice-symbol" :size="17" />
      <RoleAvatar v-else :avatar="bot(option.value) || 'default'" :size="32" />
    </template>
  </ChoiceMenu>
</template>
<style>
button.role-select {
  max-width: min(215px, 100%);
  gap: 5px;
  padding: 3px 6px;
  font-size: 12.5px;
  border-radius: var(--radius-button);
  color: var(--normal);
  min-width: 0;
}
button.role-select[aria-expanded='true'] {
  background: var(--selected);
  color: var(--accent);
}
button.queued-role {
  max-width: min(190px, 44%);
  background: var(--raised);
}
</style>
