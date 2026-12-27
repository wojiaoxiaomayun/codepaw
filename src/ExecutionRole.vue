<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, Eye } from 'lucide-vue-next'
import { roles, avatarOf } from './roles'
import { previewWork } from './roleTurns'
import type { Draft } from './draft'
import type { Task } from './tasks'
import RoleAvatar from './RoleAvatar.vue'
import ChoiceMenu from './ChoiceMenu.vue'

const id = defineModel<string>()
const props = defineProps<{ draft?: Draft; task?: Task; text?: string }>()
const current = computed(() => roles.value.find((r) => r.id === id.value))
const options = computed(() => [
  { value: '', label: '无角色' },
  ...roles.value
    .filter((r) => !r.archived || r.id === id.value)
    .map((r) => ({ value: r.id, label: r.name, hint: r.summary, tag: r.archived ? '已归档' : undefined })),
])
const caption = computed(() =>
  current.value
    ? current.value.name + (current.value.archived ? ' · 已归档' : '')
    : id.value
      ? '角色已失效'
      : '无角色',
)
function avatar(value: string) {
  const r = roles.value.find((item) => item.id === value)
  return r ? avatarOf(r) : 'default'
}
function preview() {
  if (!current.value) return
  const t = props.task
  previewWork(
    current.value.id,
    props.draft,
    t ? { refs: t.refs, text: props.text || '', params: t.params, appAccess: t.appAccess } : undefined,
  )
}
</script>
<template>
  <div class="row execution-role">
    <ChoiceMenu
      kind="role"
      form
      label="执行角色"
      :caption="caption"
      trigger-class="control work-picker"
      :value="id || ''"
      :options="options"
      @change="id = $event || undefined"
    >
      <RoleAvatar :avatar="avatar(id || '')" :size="21" />
      <span class="truncate">{{ caption }}</span><ChevronDown :size="13" />
      <template #leading="{ option }"><RoleAvatar :avatar="avatar(option.value)" :size="32" /></template>
    </ChoiceMenu>
    <button v-if="current" type="button" class="plain" title="预览执行角色" @click="preview">
      <Eye :size="15" />预览
    </button>
  </div>
</template>
<style scoped>
.execution-role {
  min-width: 0;
  max-width: 100%;
  gap: 8px;
  flex-wrap: wrap;
}
.execution-role :deep(.work-picker) {
  min-width: 0;
  max-width: min(230px, 100%);
  gap: 7px;
  padding: 6px 10px;
  border-radius: var(--radius-button);
  color: var(--normal);
  background: var(--raised);
}
.execution-role button.plain {
  font-size: 13px;
  gap: 6px;
  padding: 7px 9px;
}
</style>
