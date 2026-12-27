<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ShieldCheck } from 'lucide-vue-next'
import { approvals } from './codepaw'
const dialog = ref<HTMLDialogElement>()
const current = computed(() => approvals.value[0])
watch(
  current,
  (a) => {
    dialog.value?.close()
    if (a) dialog.value?.showModal()
  },
  { flush: 'post' },
)
</script>
<template>
  <dialog
    ref="dialog"
    class="lib-dialog lib-editor app-approval"
    aria-labelledby="approval-title"
    @cancel.prevent="current?.resolve(false)"
  >
    <template v-if="current">
      <header class="editor-head">
        <div class="source">
          <ShieldCheck :size="17" />CodePaw 请求确认<span v-if="approvals.length > 1"
            >另有 {{ approvals.length - 1 }} 项</span
          >
        </div>
        <h2 id="approval-title">{{ current.title }}</h2>
      </header>
      <div class="scroll editor-body" :key="current.id">
        <dl>
          <div>
            <dt>发起会话</dt>
            <dd>{{ current.source }}</dd>
          </div>
          <div v-for="(v, k) in current.details" :key="k">
            <dt>{{ k }}</dt>
            <dd>{{ typeof v === 'string' ? v : JSON.stringify(v, null, 2) }}</dd>
          </div>
        </dl>
        <details v-if="current.identifiers" class="identifiers">
          <summary>核对完整 ID</summary>
          <div>{{ current.identifiers }}</div>
        </details>
      </div>
      <div class="footbar">
        <span class="lib-muted">仅对本次操作有效</span>
        <button class="plain ml" autofocus @click="current.resolve(false)">拒绝</button>
        <button class="primary" @click="current.resolve(true)">允许一次</button>
      </div>
    </template>
  </dialog>
</template>
<style scoped>
.app-approval {
  width: min(520px, 94vw);
  font-size: 14px;
  overflow-wrap: anywhere;
}
.app-approval .editor-head h2 {
  white-space: normal;
}
.identifiers {
  margin-top: 16px;
}
.identifiers summary {
  cursor: pointer;
  padding-block: 6px;
  color: var(--accent);
}
.identifiers div {
  white-space: pre-wrap;
  unicode-bidi: plaintext;
  line-height: 1.7;
  font-size: 13px;
}
.source,
.footbar {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.source {
  color: var(--accent);
  margin-bottom: 12px;
}
dl {
  display: grid;
  gap: 16px;
  line-height: 1.65;
  margin: 0;
}
dl > div {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  gap: 12px;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
  white-space: pre-wrap;
  unicode-bidi: plaintext;
}
.footbar {
  flex-shrink: 0;
}
.footbar button {
  min-height: 38px;
  padding: 8px 16px;
  font-size: 14px;
}
</style>
