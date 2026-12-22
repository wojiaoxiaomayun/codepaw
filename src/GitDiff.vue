<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue'
import { callWith } from 'mygo-runtime'
import { message } from './board'
import type { GitFile, GitPatch } from './git'
import PatchView from './PatchView.vue'

const props = defineProps<{ root: string; file: GitFile }>()
const patch = ref<GitPatch>()
const error = ref('')
const source = computed(() =>
  props.file.staged
    ? 'HEAD'
    : props.file.kind === '?'
      ? '空文件'
      : props.file.kind === 'U'
        ? '合并冲突'
        : '暂存区',
)
const dest = computed(() => (props.file.staged ? '暂存区' : '工作区'))
let pending: AbortController | undefined
watch(
  () => [props.file, props.root] as const,
  async ([f, root]) => {
    pending?.abort()
    const job = (pending = new AbortController())
    error.value = ''
    try {
      const next = await callWith<GitPatch>('Board.GitDiff', [root, f.path, f.staged], { signal: job.signal })
      if (!job.signal.aborted && (patch.value?.text !== next.text || patch.value?.note !== next.note))
        patch.value = next
    } catch (e) {
      if (!job.signal.aborted) error.value = message(e)
    }
  },
  { immediate: true },
)
onUnmounted(() => pending?.abort())
</script>

<template>
  <PatchView :file="file" :patch="patch" :error="error" :source="source" :dest="dest" />
</template>
