<script setup lang="ts">
import { computed } from 'vue'
const props = withDefaults(defineProps<{ avatar: string; size?: number }>(), { size: 22 })
const position = computed(() => {
  const i = Number(props.avatar.slice(-1)) || 0
  return (i % 3) * 50 + '% ' + Math.floor(i / 3) * 100 + '%'
})
</script>
<template>
  <span
    aria-hidden="true"
    class="role-avatar"
    :class="{ 'default-avatar': avatar === 'default' }"
    :style="{ width: size + 'px', height: size + 'px', backgroundPosition: position }"
  />
</template>
<style scoped>
.role-avatar {
  display: inline-block;
  flex: none;
  border-radius: var(--radius-option);
  background: var(--raised) url('./role-bots.webp') no-repeat;
  background-size: 300% 200%;
}
.default-avatar {
  background-image: url('./role-default.webp');
  background-size: cover;
}
</style>
