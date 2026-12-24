<script setup lang="ts">
import { ref } from 'vue'
import { ChevronDown, FolderOpen, MessageCircleDashed } from 'lucide-vue-next'
import { nameOf } from './board'
import { projectOptions } from './projectOptions'
import ChoiceMenu from './ChoiceMenu.vue'
import GitBranchPicker from './GitBranchPicker.vue'

defineProps<{ cwd: string; disabled?: boolean }>()
const emit = defineEmits<{ change: [path: string]; temporary: [] }>()
const menu = ref<InstanceType<typeof ChoiceMenu>>()
defineExpose({ open: () => menu.value?.open() })
</script>

<template>
  <div class="row session-targets">
    <ChoiceMenu
      ref="menu"
      trigger-class="folder-control"
      kind="project"
      label="选择项目"
      :options="projectOptions"
      :value="cwd"
      :disabled="disabled"
      @change="emit('change', $event)"
    >
      <FolderOpen :size="16" />
      <span class="truncate">{{ cwd ? nameOf(cwd) : '选择项目' }}</span>
      <ChevronDown :size="13" />
    </ChoiceMenu>
    <GitBranchPicker v-if="cwd" :cwd="cwd" />
    <button
      v-else
      type="button"
      class="temporary-target"
      :disabled="disabled"
      @click="emit('temporary')"
      title="将当前草稿用作临时会话，文件保存在独立目录"
    >
      <MessageCircleDashed :size="15" />临时会话
    </button>
  </div>
</template>
<style scoped>
.session-targets {
  gap: 8px;
}
.session-targets:has(.temporary-target) {
  flex-wrap: wrap;
}
.temporary-target {
  color: var(--normal);
  border: 1px solid var(--border);
  border-radius: var(--radius-button);
  min-height: 31px;
  padding: 5px 10px;
  gap: 7px;
  font-size: 13px;
}
.intro-targets .temporary-target {
  border-radius: var(--radius-pill);
}
.temporary-target:hover,
.temporary-target:focus-visible {
  color: var(--accent);
  border-color: var(--edge);
}
</style>
