<script setup lang="ts">
import { computed } from 'vue'
import { Box, Brain, Cpu, FolderPen, SlidersHorizontal } from 'lucide-vue-next'
import AccessMenu from './AccessMenu.vue'
import ChoiceMenu, { type Choice } from './ChoiceMenu.vue'
import { defaultModel, models, sessionDefaults } from './board'
import type { Access } from './defaults'

const props = defineProps<{
  form?: boolean
  disabled?: boolean
  history?: boolean
  preferences?: boolean
  prediction?: boolean
}>()
const model = defineModel<string>('model', { required: true })
const access = defineModel<Access>('access')
const effort = defineModel<string>('effort', { required: true })
const current = computed(() => models.value.find((m) => m.model === (model.value || defaultModel.value)))
const effortNames: Record<string, string> = {
  none: '无',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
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
const displayEffort = computed(() => (effortChoices.value.length > 1 ? effortCaption.value : ''))
const summary = computed(() => [caption.value, displayEffort.value].filter(Boolean).join(' · '))
defineExpose({
  summary,
  caption,
  effortCaption: displayEffort,
})
</script>
<template>
  <div :class="form ? 'form-row row' : 'option-slot'">
    <template v-if="form"><Cpu :size="16" />{{ prediction ? '预测模型' : '模型' }}</template>
    <ChoiceMenu
      kind="model"
      :label="prediction ? '预测模型' : '选择模型'"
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
      :label="prediction ? '预测推理强度' : '推理强度'"
      :value="effort"
      :options="effortChoices"
      :caption="effortCaption"
      :disabled="disabled"
      :form="form"
      @change="effort = $event"
    />
  </div>
  <div v-if="access" :class="form ? 'form-row row' : 'option-slot'">
    <template v-if="form"><FolderPen :size="16" />访问权限</template>
    <AccessMenu v-model="access" :form="form" :preferences="preferences" :disabled="disabled" />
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
