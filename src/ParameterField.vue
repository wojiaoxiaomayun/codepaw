<script setup lang="ts">
import { computed } from 'vue'
import { Folder, X } from 'lucide-vue-next'
import ChoiceMenu from './ChoiceMenu.vue'
import DatePicker from './DatePicker.vue'
import { folderPath, ordinaryResources, expandResources } from './resources'
import { presets, relativeDate, selectedValues, type Parameter } from './parameters'
const props = defineProps<{ param: Parameter; exclude?: string; defaults?: boolean }>()
const value = defineModel<string>({ required: true })
const label = computed(() => (props.defaults ? '默认值' : props.param.name))
const choices = computed(() => (props.param.options || []).map((v) => ({ value: v, label: v })))
const resources = computed(() =>
  ordinaryResources.value
    .filter((r) => {
      if (r.id === props.exclude) return false
      try {
        return !expandResources([r.id]).entries.some((v) => v.id === props.exclude || v.mcp || v.skill)
      } catch {
        return false
      }
    })
    .map((r) => ({ value: r.id, label: r.name, hint: folderPath(r.parent), icon: Folder })),
)
const multiple = computed(() => selectedValues(value.value))
function toggle(option: string) {
  const next = multiple.value.includes(option)
    ? multiple.value.filter((v) => v !== option)
    : [...multiple.value, option]
  value.value = next.length ? JSON.stringify(next) : ''
}
function day(index: number) {
  return computed({
    get: () => value.value.split(' 至 ')[index] || '',
    set: (s: string) => {
      const pair = value.value.split(' 至 ')
      pair[index] = s
      value.value = (pair[0] || '') + ' 至 ' + (pair[1] || '')
    },
  })
}
const start = day(0),
  end = day(1)
</script>
<template>
  <div class="parameter-field">
    <textarea
      v-if="param.kind === 'multiline'"
      rows="3"
      v-model="value"
      :aria-label="label"
      placeholder="输入内容"
    />
    <template v-else-if="param.kind === 'multi'">
      <div class="variable-options">
        <button
          v-for="v of param.options"
          :key="v"
          type="button"
          class="secondary"
          :aria-pressed="multiple.includes(v)"
          @click="toggle(v)"
        >
          {{ v }}
        </button>
        <small v-if="!choices.length">请先填写选项</small>
      </div>
    </template>
    <div v-else-if="param.kind === 'single' || param.kind === 'resource'" class="row picker">
      <ChoiceMenu
        kind="field"
        :label="label"
        :caption="value ? undefined : param.kind === 'resource' ? '选择资源' : '请选择'"
        :search-placeholder="param.kind === 'resource' ? '搜索资源或分组' : undefined"
        :value="value"
        :options="param.kind === 'resource' ? resources : choices"
        @change="value = $event"
      />
      <button type="button" class="icon" v-if="value" :title="'清空' + label" @click="value = ''">
        <X />
      </button>
    </div>
    <template v-else-if="param.kind === 'date' || param.kind === 'range'">
      <div v-if="!defaults" class="variable-options">
        <button
          type="button"
          class="secondary"
          v-for="[key, name] of presets.slice(0, param.kind === 'date' ? 3 : undefined)"
          :key="key"
          :aria-pressed="value === relativeDate(key, param.kind === 'range')"
          @click="value = relativeDate(key, param.kind === 'range')"
        >
          {{ name }}
        </button>
      </div>
      <div class="row dates">
        <DatePicker v-if="param.kind === 'date'" v-model="value" :label="label" />
        <template v-else>
          <DatePicker v-model="start" :label="label + '开始日期'" /><span>至</span
          ><DatePicker v-model="end" :label="label + '结束日期'" />
        </template>
        <button v-if="value" type="button" class="icon" :title="'清空' + label" @click="value = ''">
          <X />
        </button>
      </div>
    </template>
    <input
      v-else
      type="text"
      v-model="value"
      :aria-label="label"
      :inputmode="param.kind === 'number' ? 'decimal' : 'text'"
      :placeholder="param.kind === 'number' ? '输入数字' : '输入内容'"
    />
    <small v-if="param.kind === 'number' && (param.min != null || param.max != null)"
      >范围 {{ param.min ?? '不限' }} 至 {{ param.max ?? '不限' }}</small
    >
  </div>
</template>
<style scoped>
.parameter-field {
  display: grid;
  gap: 9px;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
.picker,
.dates,
.variable-options {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.dates,
.variable-options {
  flex-wrap: wrap;
}
.picker :deep(button.choice-trigger.field) {
  flex: 1;
  min-width: 0;
}
.dates :deep(.date-trigger) {
  flex: 1 1 132px;
  min-width: 0;
  justify-content: flex-start;
  min-height: 40px;
  font-size: 14px;
}
.variable-options button {
  min-height: 32px;
  padding: 6px 12px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.variable-options button[aria-pressed='true'] {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--selected);
}
</style>
