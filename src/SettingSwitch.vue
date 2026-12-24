<script setup lang="ts">
import { useId } from 'vue'
import InfoHint from './InfoHint.vue'

defineProps<{ label: string; hint: string; name?: string }>()
const enabled = defineModel<boolean>({ required: true })
const id = useId()
</script>

<template>
  <div class="row preference">
    <div class="hint-title">
      <label :for="id"><slot />{{ label }}</label>
      <InfoHint :label="name || label" :text="hint" :description-id="id + '-hint'" />
    </div>
    <input
      :id="id"
      v-model="enabled"
      type="checkbox"
      class="ui-switch"
      role="switch"
      :aria-label="name || label"
      :aria-describedby="id + '-hint'"
    />
  </div>
</template>

<style scoped>
.preference .ui-switch {
  margin-left: auto;
}
label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
</style>
