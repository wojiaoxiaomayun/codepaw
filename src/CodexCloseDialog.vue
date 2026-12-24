<script setup lang="ts">
import { ref, watch } from 'vue'
import { Monitor, TriangleAlert } from 'lucide-vue-next'
import { proxyBusy } from './board'
import { cancelCodexDownload, codexUpdate, confirmCodexClose } from './updates'

const dialog = ref<HTMLDialogElement>()
watch(
  () => codexUpdate.closePrompt,
  (prompt) => {
    dialog.value?.close()
    if (prompt) dialog.value?.showModal()
  },
  { flush: 'post' },
)
</script>

<template>
  <dialog
    ref="dialog"
    class="modal codex-close"
    aria-labelledby="codex-close-title"
    aria-describedby="codex-close-detail codex-close-risk"
    @cancel.prevent="cancelCodexDownload"
    @keydown.stop
  >
    <template v-if="codexUpdate.closePrompt">
      <h3 id="codex-close-title">关闭 ChatGPT 并更新 Codex？</h3>
      <div class="row running">
        <Monitor :size="18" />
        <div>
          <strong>ChatGPT 桌面版</strong>
          <span>
            {{ codexUpdate.closePrompt.instances.length }} 个实例 · {{ codexUpdate.closePrompt.processes }} 个进程
          </span>
          <p>主进程 PID {{ codexUpdate.closePrompt.instances.join('、') }}</p>
        </div>
      </div>
      <p id="codex-close-detail">
        {{ codexUpdate.progress === 100 ? '下载完成后检测到新开的 ChatGPT。' : '下载并校验安装包后，' }}CodePaw
        会强制关闭 ChatGPT 及其后台进程，再安装更新。更新成功后只重启 CodePaw，不会自动启动 ChatGPT。
      </p>
      <p id="codex-close-risk" class="row risk">
        <TriangleAlert :size="16" />
        <span>ChatGPT 任务会中断，未保存的内容可能丢失。</span>
      </p>
      <p v-if="proxyBusy" role="status">请等待 CodePaw 的任务和审批结束后再继续。</p>
      <div class="row actions">
        <button class="secondary" autofocus :disabled="codexUpdate.approving" @click="cancelCodexDownload">
          取消
        </button>
        <button class="primary" :disabled="codexUpdate.approving || proxyBusy" @click="confirmCodexClose">
          关闭并继续更新
        </button>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.codex-close {
  width: min(448px, 100vw - 24px);
  max-height: calc(100dvh - 24px);
  overflow: auto;
  color: var(--normal);
  font-size: 13px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
h3,
strong {
  color: var(--text);
}
.running {
  margin: 14px 0;
  padding: 11px 14px;
  gap: 12px;
  border-radius: var(--radius-menu);
  background: var(--raised);
}
.running svg {
  color: var(--accent);
}
.running span {
  display: inline-block;
  margin-left: 8px;
}
.running p {
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.risk {
  align-items: flex-start;
  margin-top: 10px;
  color: var(--amber);
}
.risk svg {
  margin-top: 3px;
}
.risk span {
  text-wrap: balance;
}
.actions {
  margin-top: 20px;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
