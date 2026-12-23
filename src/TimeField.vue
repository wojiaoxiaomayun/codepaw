<script setup lang="ts">
import { computed } from 'vue'
import ChoiceMenu from './ChoiceMenu.vue'

const value = defineModel<string>({ required: true })
const parts = computed(() => value.value.split(':'))
function options(count: number, unit: string) {
  return Array.from({ length: count }, (_, i) => {
    const value = String(i).padStart(2, '0')
    return { value, label: value + ' ' + unit }
  })
}
const hours = options(24, '时')
const minutes = options(60, '分')
</script>
<template>
  <div class="time-field" role="group" aria-label="执行时间">
    <ChoiceMenu
      kind="field"
      label="小时"
      :value="parts[0]"
      :options="hours"
      match-width
      @change="value = $event + ':' + parts[1]"
    />
    <ChoiceMenu
      kind="field"
      label="分钟"
      :value="parts[1]"
      :options="minutes"
      match-width
      @change="value = parts[0] + ':' + $event"
    />
  </div>
</template>
<style scoped>
.time-field {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
</style>
