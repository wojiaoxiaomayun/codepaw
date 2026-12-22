<script setup lang="ts">
import { ref } from 'vue'
import { CodeXml } from 'lucide-vue-next'

defineProps<{ icon?: string; size: number }>()
const failed = ref<string>()
</script>

<template>
  <img
    v-if="icon && icon !== failed"
    :src="icon"
    :width="size"
    :height="size"
    alt=""
    draggable="false"
    @error="failed = icon"
  />
  <CodeXml v-else :size="size" aria-hidden="true" />
</template>

<style scoped>
img {
  flex-shrink: 0;
  object-fit: contain;
}
</style>
