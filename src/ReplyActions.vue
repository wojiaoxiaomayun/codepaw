<script setup lang="ts">
import { computed } from 'vue'
import { Copy, GitFork, BookMarked } from 'lucide-vue-next'
import { pickedText } from './resources'
import { navigate } from './board'
import type { Item } from './board'
import { copy } from './messageActions'
import { messageText } from './messageContent'

const props = defineProps<{ item: Item; forking?: boolean }>()
const emit = defineEmits<{ fork: [turnId: string] }>()
const text = computed(() => messageText(props.item))
</script>

<template>
  <div v-if="text" class="row message-actions">
    <button title="复制回复" class="icon copy" @click="copy(text, '回复')"><Copy /></button>
    <button title="保存到资源库" class="icon" @click="pickedText=text; navigate('resources')"><BookMarked /></button>
    <button
      v-if="item.turnId"
      :disabled="forking"
      title="从此回复新建分支"
      class="icon"
      @click="emit('fork', item.turnId)"
    >
      <GitFork />
    </button>
  </div>
</template>
