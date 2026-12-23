<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import { call } from 'mygo-runtime'
import { ArrowUpRight, Cable, CircleAlert, Copy, LoaderCircle, RefreshCw, Square } from 'lucide-vue-next'
import { connected, message, toast } from './board'
import { copy } from './messageActions'

type Service = {
  id: string
  pid: number
  name: string
  executable: string
  addresses: string[]
}

const id = useId()
const services = shallowRef<Service[]>([])
const total = computed(() => services.value.reduce((count, s) => count + s.addresses.length, 0))
const panel = ref<HTMLElement>()
const confirming = ref('')
const stopping = ref('')
const busy = ref(false)
const error = ref('')
let timer: number

async function refresh() {
  if (document.hidden || busy.value || stopping.value) return
  busy.value = true
  try {
    const result = await call<Service[]>('Board.ListPortServices')
    if (!Array.isArray(result)) throw new Error('未收到端口列表')
    services.value = result
    if (!result.some((s) => s.id === confirming.value)) confirming.value = ''
    error.value = ''
  } catch (e) {
    error.value = message(e)
    confirming.value = ''
  } finally {
    busy.value = false
  }
}

function toggle() {
  confirming.value = ''
  if (panel.value?.matches(':popover-open')) void refresh()
}

async function open(address: string) {
  try {
    await call('Board.OpenTerminalURL', 'http://' + address)
  } catch (e) {
    toast('打开地址失败 · ' + message(e))
  }
}

async function confirmStop(service: Service) {
  confirming.value = service.id
  await nextTick()
  // Keep the prompt reachable when a process owns many listeners.
  const prompt = panel.value?.querySelector('.confirm')
  prompt?.scrollIntoView({ block: 'nearest' })
  prompt?.querySelector('button')?.focus()
}

async function stop(service: Service) {
  if (stopping.value || busy.value || confirming.value !== service.id) return
  stopping.value = service.id
  try {
    await call('Board.StopPortService', service.id)
    toast('已停止 ' + service.name + ' · PID ' + service.pid)
  } catch (e) {
    toast(message(e))
  } finally {
    confirming.value = ''
    stopping.value = ''
    await refresh()
  }
}

// Keep tracking surviving services across turns and app-server reconnects.
watch(connected, (ready) => {
  if (ready) void refresh()
})
onMounted(() => {
  timer = window.setInterval(refresh, 4000)
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('focus', refresh)
})
onUnmounted(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', refresh)
  window.removeEventListener('focus', refresh)
})
</script>

<template>
  <button
    class="ports-trigger"
    :popovertarget="id"
    :title="error || '查看 Codex 启动的端口 · ' + total"
    :aria-label="'Codex 端口 · ' + total"
    aria-haspopup="dialog"
  >
    <Cable :size="16" /><span class="ports-label">端口</span>
    <CircleAlert v-if="error" class="red" :size="14" />
    <b v-else-if="total" :key="total">{{ total }}</b>
  </button>
  <div
    :id="id"
    ref="panel"
    popover="auto"
    role="dialog"
    aria-label="Codex 端口"
    class="ports-panel scroll"
    @toggle="toggle"
  >
    <div class="row heading">
      <h3>运行中的端口</h3>
      <button class="icon ml" title="刷新端口" :disabled="busy || !!stopping" @click="refresh">
        <RefreshCw :class="{ spin: busy }" />
      </button>
    </div>
    <p class="scope">仅显示当前 CodePaw 实例中由 Codex 启动的服务</p>
    <p v-if="error" class="red" role="alert">刷新失败 · {{ error }}</p>
    <p v-else-if="!total" class="ports-empty" role="status">
      {{ connected ? '暂未检测到正在监听的端口' : 'Codex 尚未连接' }}
    </p>
    <section v-for="service in services" :key="service.id" class="service">
      <div class="row">
        <i class="dot ok" />
        <strong class="truncate" :title="service.executable">{{ service.name }}</strong>
        <span class="pid">PID {{ service.pid }}</span>
        <button
          v-if="confirming !== service.id"
          class="plain ml stop"
          :disabled="!!stopping || !!error"
          :aria-label="'停止 ' + service.name + ' · PID ' + service.pid"
          @click="confirmStop(service)"
        >
          <Square :size="11" fill="currentColor" />停止
        </button>
      </div>
      <div v-for="address in service.addresses" :key="address" class="endpoint row">
        <button
          class="address mono"
          :title="'复制 http://' + address"
          @click="copy('http://' + address, '地址')"
        >
          <span class="truncate">{{ address }}</span><Copy :size="13" />
        </button>
        <button class="icon ml" :title="'在浏览器中打开 http://' + address" @click="open(address)">
          <ArrowUpRight />
        </button>
      </div>
      <div v-if="confirming === service.id" class="confirm">
        <p>强制结束该进程将关闭上方 {{ service.addresses.length }} 个端口。</p>
        <div class="row">
          <button class="plain ml" :disabled="!!stopping" @click="confirming = ''">取消</button>
          <button class="plain stop danger" :disabled="!!stopping || busy" @click="stop(service)">
            <LoaderCircle v-if="stopping" class="spin" :size="13" />确认停止
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.ports-trigger {
  gap: 6px;
  padding: 5px 7px;
  font-size: 13px;
  color: var(--normal);
}
.ports-trigger:has(+ :popover-open) {
  background: var(--highlight);
  color: var(--accent);
}
.ports-trigger b {
  padding: 0 5px;
  min-width: 18px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--green) 12%, transparent);
  color: var(--green);
  font-size: 12px;
  font-weight: 600;
}
.ports-panel {
  position: fixed;
  margin: 0;
  inset: 60px calc(var(--controls, 0px) + 14px) auto auto;
  width: min(354px, 95vw);
  max-height: min(560px, 100dvh - 76px);
  padding: 14px 17px 6px;
  border: 1px solid var(--edge);
  border-radius: 16px;
  background: var(--surface);
  color: var(--normal);
  box-shadow: 0 12px 40px #0003;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  overscroll-behavior: contain;
}
.heading h3 {
  font-size: 15px;
  color: var(--text);
}
.scope,
.pid {
  font-size: 12px;
  color: var(--muted);
}
.pid {
  white-space: nowrap;
}
.ports-panel > p {
  margin: 0 0 12px;
  overflow-wrap: anywhere;
}
.ports-empty {
  border-top: 1px solid var(--border);
  padding: 22px 0 12px;
  color: var(--muted);
  text-align: center;
}
.service {
  padding: 10px 0 12px;
  border-top: 1px solid var(--border);
}
.service > .row {
  min-height: 29px;
}
.service strong {
  font-weight: 550;
}
.endpoint {
  margin-top: 5px;
  border-radius: 9px;
  background: var(--side);
  padding: 2px 4px;
}
.address {
  min-width: 0;
  padding: 5px 7px;
  color: var(--accent);
  font-size: 12.5px;
}
.address svg {
  color: var(--muted);
}
.confirm {
  font-size: 12px;
  padding-top: 10px;
}
.confirm .row {
  margin-top: 8px;
}
.stop.danger,
.stop:not(:disabled):hover {
  color: var(--red);
  background: color-mix(in srgb, var(--red) 12%, transparent);
}
@container toolbar (max-width: 830px) {
  .ports-label {
    display: none;
  }
  .ports-trigger {
    gap: 3px;
    padding-inline: 4px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .ports-trigger b,
  .ports-panel .confirm {
    animation: fade-in 170ms ease-out;
  }
}
</style>
