<script setup lang="ts">
import { computed, ref } from 'vue'
import { ShieldQuestion } from 'lucide-vue-next'
import { respond, respondAsync, type Prompt, type Session } from './board'
import QuestionCard from './QuestionCard.vue'
const props = defineProps<{ s: Session; p: Prompt }>()
const params = computed(() => props.p.params)
const busy = ref(false)
const fileInfo = computed(() =>
  props.s.items
    .findLast((i) => i.id === params.value.itemId)
    ?.changes?.map((f) => f.path + '\n' + f.diff)
    .join('\n'),
)

async function answer(values?: Record<string, string>) {
  if (busy.value) return
  busy.value = true
  try {
    if (props.p.asyncTurnId) return await respondAsync(props.s, props.p, values)
    const answers = Object.fromEntries(
      Object.entries(values || {}).map(([id, value]) => [id, { answers: [value] }]),
    )
    await respond(props.s, props.p, { answers })
  } finally {
    busy.value = false
  }
}

async function decide(accept: boolean) {
  if (busy.value) return
  busy.value = true
  const result =
    props.p.method === 'item/permissions/requestApproval'
      ? { permissions: accept ? params.value.permissions : {}, scope: 'turn' }
      : {
          decision: accept
            ? 'accept'
            : params.value.availableDecisions?.includes('decline') || !params.value.availableDecisions
              ? 'decline'
              : 'cancel',
        }
  await respond(props.s, props.p, result)
  busy.value = false
}
</script>
<template>
  <QuestionCard v-if="params.questions?.length" :questions="params.questions" :busy="busy" @reply="answer" />
  <div v-else class="approval scroll">
    <b class="row"
      ><ShieldQuestion :size="16" />{{
        params.permissions ? '申请本轮额外权限' : params.command ? '允许执行命令？' : '允许修改文件？'
      }}</b
    >
    <p v-if="params.reason">{{ params.reason }}</p>
    <pre class="log">{{
      params.command || fileInfo || JSON.stringify(params.permissions || params, null, 2)
    }}</pre>
    <small>{{ params.cwd }}</small>
    <div class="row">
      <button class="secondary ml" :disabled="busy" @click="decide(false)">拒绝</button>
      <button
        class="primary"
        :disabled="busy || (!!params.availableDecisions && !params.availableDecisions.includes('accept'))"
        @click="decide(true)"
      >
        允许本次
      </button>
    </div>
  </div>
</template>
