<script setup lang="ts">
import { computed } from 'vue'
import { Download, LoaderCircle, RotateCw } from 'lucide-vue-next'
import { proxyBusy, toast } from './board'
import {
  codexStatus,
  codexUpdate,
  installCodexUpdate,
  installUpdate,
  restartDisabled,
  restartForUpdate,
  update,
} from './updates'

const appDownloading = computed(() => update.busy === 'downloading')
const codexDownloading = computed(() => codexUpdate.busy === 'downloading')
const restartHint = computed(() => {
  const versions = [
    update.ready && 'CodePaw v' + update.latest,
    codexUpdate.ready && 'Codex v' + codexUpdate.release?.current,
  ].filter(Boolean)
  const hint = update.restartBlocked
    ? '请先完成设置中的操作'
    : restartDisabled.value
      ? '请等待更新完成'
      : '重启 CodePaw 后生效'
  return versions.join(' 和 ') + ' 已就绪，' + hint
})
const codexHint = computed(() => {
  if (codexUpdate.ready) return restartHint.value
  const hint = codexUpdate.busy
    ? codexStatus.value
    : proxyBusy.value
      ? '请等待任务和审批结束后再更新'
      : '更新成功后自动重启 CodePaw'
  return 'Codex v' + codexUpdate.release?.latest + ' · ' + hint
})

async function run(product: 'CodePaw' | 'Codex') {
  const source = product === 'Codex' ? codexUpdate : update
  if (source.ready) await restartForUpdate()
  else if (product === 'Codex') await installCodexUpdate()
  else await installUpdate()
  if (source.error) toast(product + ' · ' + source.error)
}
</script>

<template>
  <button
    v-if="update.latest && update.busy !== 'checking'"
    type="button"
    class="update-action app-update"
    :disabled="appDownloading || (update.ready && restartDisabled)"
    :aria-label="update.ready ? '重启更新 CodePaw' : appDownloading ? 'CodePaw 下载中' : '下载更新 CodePaw'"
    :title="
      update.ready ? restartHint : (appDownloading ? '正在下载并校验' : '下载') + ' CodePaw v' + update.latest
    "
    @click="run('CodePaw')"
  >
    <template v-if="appDownloading"><LoaderCircle :size="15" class="spin" />下载中</template>
    <template v-else>
      <RotateCw v-if="update.ready" :size="15" /><Download v-else :size="15" />
      <span>{{ update.ready ? '重启' : '下载' }}<span class="suffix">更新</span></span>
    </template>
  </button>
  <button
    v-if="
      codexUpdate.busy !== 'checking' && (codexUpdate.release?.latest || (codexUpdate.ready && !update.ready))
    "
    type="button"
    class="update-action codex-update"
    :disabled="codexUpdate.ready ? restartDisabled : !!codexUpdate.busy || proxyBusy"
    :aria-label="
      codexUpdate.ready ? '重启更新 Codex' : codexUpdate.busy ? 'Codex ' + codexStatus : '更新 Codex'
    "
    :title="codexHint"
    @click="run('Codex')"
  >
    <i class="codex-icon" aria-hidden="true"></i>
    <span v-if="codexDownloading">{{ codexUpdate.progress }}%</span>
    <span v-else-if="codexUpdate.busy">安装中</span>
    <span v-else-if="codexUpdate.ready">重启<span class="suffix">更新</span></span>
    <span v-else>更新<span class="suffix"> Codex</span></span>
  </button>
</template>

<style scoped>
.update-action {
  --tint: var(--accent);
  min-width: 93px;
  gap: 6px;
  padding: 5px 10px;
  color: var(--tint);
  background: color-mix(in srgb, var(--tint) 12%, transparent);
  font-size: var(--type-label);
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}
.codex-update {
  --tint: var(--blue);
  min-width: 110px;
}
.codex-icon {
  width: 15px;
  height: 15px;
  background: currentColor;
  mask: url('/codex-desktop.png') center / contain no-repeat;
}
.update-action:not(:disabled):hover {
  color: var(--tint);
  background: color-mix(in srgb, var(--tint) 21%, transparent);
}
.update-action:disabled {
  opacity: 0.75;
}
@container toolbar (max-width: 750px) {
  .update-action {
    min-width: 67px;
    padding-inline: 6px;
    gap: var(--item-gap);
    font-size: var(--type-caption);
  }
  .suffix {
    display: none;
  }
}
@container toolbar (max-width: 520px) {
  .update-action {
    min-width: 63px;
    padding-inline: 4px;
  }
}
</style>
