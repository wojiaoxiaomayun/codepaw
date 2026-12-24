<script setup lang="ts">
import { ExternalLink } from 'lucide-vue-next'
import SettingSwitch from './SettingSwitch.vue'

defineProps<{
  name: string
  icon: string
  version?: string
  link?: string
  linkName?: string
  linkTitle?: string
  switchLabel: string
  switchName?: string
  hint: string
  status: string
}>()
defineEmits<{ open: [] }>()
const enabled = defineModel<boolean>({ required: true })
</script>

<template>
  <section class="update-section" :aria-label="name">
    <div class="row version-info">
      <img :src="icon" width="44" height="44" alt="" />
      <div>
        <strong>{{ name }}</strong>
        <p v-if="version">v{{ version }}<span class="platform"> · Windows x64</span></p>
        <p v-else>Windows x64</p>
      </div>
      <button
        v-if="link"
        class="plain ml"
        :aria-label="linkName || link"
        :title="linkTitle"
        @click="$emit('open')"
      >
        {{ link }} <ExternalLink :size="13" />
      </button>
    </div>
    <SettingSwitch v-model="enabled" :label="switchLabel" :name="switchName" :hint="hint" />
    <div class="row update-actions">
      <span role="status">{{ status }}</span>
      <div v-if="$slots.actions" class="row ml"><slot name="actions" /></div>
    </div>
    <slot />
  </section>
</template>

<style scoped>
.update-section {
  color: var(--normal);
  font-size: 13px;
  overflow-wrap: anywhere;
  padding-bottom: 14px;
}
.update-section + .update-section {
  border-top: 1px solid var(--border);
  padding-top: 8px;
}
.version-info,
.update-actions,
.update-actions .row {
  flex-wrap: wrap;
}
.version-info {
  gap: 10px;
  padding: 8px 0 14px;
}
.codex-updates .version-info img {
  padding: 3px;
}
.version-info strong {
  font-size: 15px;
  color: var(--text);
}
.version-info p {
  font-size: 12px;
  color: var(--muted);
  margin-top: 3px;
}
.update-actions {
  margin-top: 10px;
}
.update-actions > span {
  flex: 1 1 145px;
}
.update-actions :slotted(button) {
  min-width: 80px;
  min-height: 28px;
  padding: 4px 8px;
  gap: 6px;
  font-size: 12px;
  line-height: 18px;
}
@media (max-width: 540px) {
  .platform {
    display: none;
  }
  .version-info {
    gap: 8px;
  }
  .version-info button {
    font-size: 12px;
    padding-inline: 4px;
  }
}
</style>
