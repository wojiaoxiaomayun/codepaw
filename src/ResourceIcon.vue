<script setup lang="ts">
import { Cable, FileText, Sparkles } from 'lucide-vue-next'
import type { Resource } from './resources'
defineProps<{ item: Resource; size?: number }>()
</script>
<template>
  <Sparkles v-if="item.skill" class="skill-icon" :size="size" />
  <Cable v-else-if="item.mcp" class="service-icon" :size="size" />
  <FileText v-else class="doc-icon" :size="size" />
</template>
<style scoped>
.doc-icon {
  color: var(--blue, var(--accent));
}
.skill-icon {
  color: var(--accent);
}
.service-icon {
  color: var(--green);
}
</style>
