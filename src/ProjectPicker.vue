<script setup lang="ts">
import { ref } from 'vue'
import { ChevronDown, FolderOpen } from 'lucide-vue-next'
import { nameOf } from './board'
import { projectOptions } from './projectOptions'
import ChoiceMenu from './ChoiceMenu.vue'
import GitBranchPicker from './GitBranchPicker.vue'

defineProps<{ cwd: string; disabled?: boolean }>()
const emit = defineEmits<{ change: [path: string] }>()
const menu = ref<InstanceType<typeof ChoiceMenu>>()
defineExpose({ open: () => menu.value?.open() })
</script>

<template>
  <div class="row">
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
  </div>
</template>
