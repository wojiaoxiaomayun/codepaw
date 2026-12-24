<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { onBeforeUnmount, ref, watch } from 'vue'
import { callWith } from 'mygo-runtime'
import { Activity, CheckCircle2, CircleAlert, LoaderCircle } from 'lucide-vue-next'
import { message, proxyBusy } from './board'
import { proxyAddress, savedSettings, type ProxyMode } from './defaults'

const mode = defineModel<ProxyMode>('mode', { required: true })
const address = defineModel<string>('address', { required: true })
const input = ref<HTMLInputElement>()
defineExpose({ focusAddress: () => input.value?.focus() })
const modes = [
  { value: 'auto', label: '自动', hint: '沿用启动时的网络环境。' },
  { value: 'direct', label: '直连', hint: '忽略继承的代理设置。' },
  { value: 'manual', label: '手动代理', hint: '支持 HTTP 和 HTTPS，默认绕过本机地址。' },
] as const
const testing = ref(false)
const result = ref('')
const status = ref<'ok' | 'caution' | 'failed'>('ok')
let job: AbortController | undefined
function reset() {
  job?.abort()
  job = undefined
  testing.value = false
  result.value = ''
}
watch([mode, address], reset)
onBeforeUnmount(reset)
async function test() {
  if (testing.value) return
  const controller = (job = new AbortController())
  result.value = ''
  testing.value = true
  try {
    const target = proxyAddress(mode.value, address.value)
    const data = await callWith<{ message: string; warning: boolean; millis: number }>(
      'Board.TestProxy',
      [mode.value, target],
      { signal: controller.signal },
    )
    if (controller.signal.aborted) return
    result.value = data.message + ' · ' + data.millis + ' ms'
    status.value = data.warning ? 'caution' : 'ok'
  } catch (e) {
    if (!controller.signal.aborted) {
      status.value = 'failed'
      result.value = message(e)
    }
  } finally {
    if (job === controller) {
      testing.value = false
      job = undefined
    }
  }
}
</script>

<template>
  <div class="proxy">
    <div class="row mode">
      <span class="hint-title">
        代理模式
        <InfoHint
          label="代理模式"
          :text="
            modes.find((m) => m.value === mode)?.hint +
            '保存后用于 Codex 和应用更新。测试连接会使用当前填写的配置。'
          "
        />
      </span>
      <div class="segments ml" role="group" aria-label="代理模式">
        <button
          v-for="option in modes"
          :key="option.value"
          :class="{ chosen: mode === option.value }"
          :aria-pressed="mode === option.value"
          @click="mode = option.value"
        >
          {{ option.label }}
        </button>
      </div>
    </div>
    <input
      v-if="mode === 'manual'"
      ref="input"
      v-model="address"
      class="address"
      aria-label="代理地址"
      placeholder="http://127.0.0.1:7890"
      autocomplete="off"
      spellcheck="false"
      maxlength="1024"
      @keydown.enter.prevent="!$event.isComposing && test()"
    />
    <p
      v-if="proxyBusy && (mode !== savedSettings.proxyMode || address !== savedSettings.proxyAddress)"
      class="hint"
    >
      保存后更新请求立即使用新配置，Codex 将在当前任务和审批结束时自动切换。
    </p>
    <div class="row connection-test">
      <button class="secondary test-proxy" :disabled="testing" @click="test">
        <LoaderCircle v-if="testing" class="spin" :size="14" /><Activity v-else :size="14" />
        {{ testing ? '测试中…' : '测试连接' }}
      </button>
      <div role="status" aria-live="polite">
        <div v-if="result" class="result row" :class="status">
          <CheckCircle2 v-if="status === 'ok'" :size="14" /><CircleAlert v-else :size="14" />
          {{ result }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mode {
  border-top: 1px solid var(--border);
  padding-top: 14px;
  font-size: 13px;
  flex-wrap: wrap;
}
.connection-test {
  margin-top: 20px;
  gap: 12px;
}
.test-proxy {
  padding: 7px 10px;
  gap: 5px;
  font-size: 12px;
  min-width: 92px;
}
.address {
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--radius-option);
  background: var(--raised);
  border: 1px solid var(--edge);
  font-size: 13px;
  margin-top: 14px;
}
.address:focus {
  border-color: var(--accent);
}
.hint {
  margin: 7px 0 0;
  color: var(--muted);
}
.hint,
.result {
  font-size: 12.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.result {
  gap: 6px;
}
.ok {
  color: var(--green);
}
.caution {
  color: var(--amber);
}
.failed {
  color: var(--red);
}
</style>
