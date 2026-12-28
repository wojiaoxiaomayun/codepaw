<script setup lang="ts">
import { addReplyToRole, replySessionKey } from './replyRole'
import { inject, computed } from 'vue'
import { Copy, GitFork, BookMarked, UserRoundPlus } from 'lucide-vue-next'
import { pickedText } from './resources'
import { navigate } from './board'
import type { Item } from './board'
import { copy } from './messageActions'
import { messageText } from './messageContent'

const props = defineProps<{ item: Item; forking?: boolean }>()
const addToRole = inject(addReplyToRole)
const fromSession = inject(replySessionKey)
const emit = defineEmits<{ fork: [turnId: string] }>()
const text = computed(() => messageText(props.item))
function saveReply() {
  pickedText.value = text.value
  navigate('resources', { fromSession })
}
</script>

<template>
  <div v-if="text" class="row message-actions">
    <button title="复制回复" class="icon copy" @click="copy(text, '回复')"><Copy /></button>
    <button title="保存到资源库" class="icon" @click="saveReply"><BookMarked /></button>
    <button
      v-if="item.turnId"
      :disabled="forking"
      title="从此回复新建分支"
      class="icon"
      @click="emit('fork', item.turnId)"
    >
      <GitFork />
    </button>
    <button v-if="addToRole" class="icon" title="添加到角色" @click="addToRole(text)">
      <UserRoundPlus />
    </button>
  </div>
</template>
