<script setup lang="ts">
import { computed } from 'vue'
import { Eye, FolderPen, ShieldAlert } from 'lucide-vue-next'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import { sessionDefaults } from './board'
import type { Access } from './defaults'

const props = defineProps<{ toolbar?: boolean; form?: boolean; preferences?: boolean; disabled?: boolean }>()
const access = defineModel<Access>({ required: true })
const modes: (Choice & { value: Access })[] = [
  { value: 'read-only', label: '只读', hint: '可阅读文件，修改或提升权限前需审批。', icon: Eye },
  {
    value: 'workspace',
    label: '项目编辑',
    hint: '可修改项目文件，额外权限按需审批。',
    icon: FolderPen,
  },
  {
    value: 'full',
    label: '完全访问权限',
    hint: '可读写项目外的文件、运行命令和联网，无需逐次审批。仅用于可信任务。',
    icon: ShieldAlert,
    caution: true,
  },
]
const choices = computed(() =>
  modes.map((m) => ({
    ...m,
    tag: !props.preferences && m.value === sessionDefaults.value.access ? '面板默认' : '',
  })),
)
const current = computed(() => modes.find((m) => m.value === access.value))
const trigger = computed(() =>
  props.toolbar
    ? 'icon choice-trigger access session-access' + (current.value?.caution ? ' caution' : '')
    : undefined,
)
</script>

<template>
  <ChoiceMenu
    kind="access"
    label="访问权限"
    :trigger-class="trigger"
    :value="access"
    :options="choices"
    :caption="!toolbar && !form && access === 'full' ? '完全访问' : undefined"
    :disabled="disabled"
    :form="form"
    @change="access = $event as Access"
  >
    <template v-if="toolbar" #default>
      <component :is="current?.icon" aria-hidden="true" />
    </template>
  </ChoiceMenu>
</template>
