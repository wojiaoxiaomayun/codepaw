<script setup lang="ts">
import { computed } from 'vue'
import { Box, Brain, Cpu, Eye, FolderPen, ShieldAlert, SlidersHorizontal } from 'lucide-vue-next'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import { defaultModel, models, sessionDefaults } from './board'
import type { Access } from './defaults'

const props = defineProps<{ form?: boolean; disabled?: boolean; history?: boolean; preferences?: boolean }>()
const model = defineModel<string>('model', { required: true })
const access = defineModel<Access>('access', { required: true })
const effort = defineModel<string>('effort', { required: true })
const current = computed(() => models.value.find((m) => m.model === (model.value || defaultModel.value)))
const effortNames: Record<string, string> = {
  none: '无',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '超高',
  max: '最高',
}
const modelChoices = computed<Choice[]>(() => [
  { value: '', label: props.history ? '原会话模型' : '跟随 Codex 设置', icon: SlidersHorizontal },
  ...models.value.map((m) => ({
    value: m.model,
    label: m.displayName || m.model,
    tag:
      !props.preferences && m.model === sessionDefaults.value.model
        ? '面板默认'
        : m.isDefault
          ? 'Codex 默认'
          : '',
    icon: Box,
  })),
])
const effortChoices = computed<Choice[]>(() => [
  { value: '', label: '跟随模型', icon: SlidersHorizontal },
  ...(current.value?.supportedReasoningEfforts || []).map(({ reasoningEffort: v }) => ({
    value: v,
    label: effortNames[v] || v,
    tag: v === current.value?.defaultReasoningEffort ? '模型默认' : '',
    icon: Brain,
  })),
])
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
const accessChoices = computed(() =>
  modes.map((m) => ({
    ...m,
    tag: !props.preferences && m.value === sessionDefaults.value.access ? '面板默认' : '',
  })),
)
const caption = computed(() =>
  !model.value && props.preferences
    ? '跟随 Codex 设置'
    : !model.value && props.history
      ? '原会话模型'
      : current.value?.displayName || model.value || defaultModel.value || '默认模型',
)
const effortCaption = computed(() => {
  if (props.preferences && !effort.value) return '跟随模型'
  const value = effort.value || current.value?.defaultReasoningEffort || ''
  return effortNames[value] || value || '默认'
})
function setModel(value: string) {
  model.value = value
  effort.value = ''
}
</script>
<template>
  <div :class="form ? 'form-row row' : 'option-slot'">
    <template v-if="form"><Cpu :size="16" />模型</template>
    <ChoiceMenu
      kind="model"
      label="选择模型"
      :value="model"
      :options="modelChoices"
      :caption="caption"
      :disabled="disabled"
      :form="form"
      @change="setModel"
    />
  </div>
  <div v-if="effortChoices.length > 1" :class="form ? 'form-row row' : 'option-slot'">
    <template v-if="form"><Brain :size="16" />推理强度</template>
    <ChoiceMenu
      kind="effort"
      label="推理强度"
      :value="effort"
      :options="effortChoices"
      :caption="effortCaption"
      :disabled="disabled"
      :form="form"
      @change="effort = $event"
    />
  </div>
  <div :class="form ? 'form-row row' : 'option-slot'">
    <template v-if="form"><FolderPen :size="16" />访问权限</template>
    <ChoiceMenu
      kind="access"
      label="访问权限"
      :value="access"
      :options="accessChoices"
      :caption="!form && access === 'full' ? '完全访问' : undefined"
      :disabled="disabled"
      :form="form"
      @change="access = $event as Access"
    />
  </div>
</template>
<style scoped>
.option-slot {
  display: contents;
}
.form-row > svg {
  color: var(--muted);
}
</style>
