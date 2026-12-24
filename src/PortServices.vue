<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import { call } from 'mygo-runtime'
import { ArrowUpRight, Cable, CircleAlert, Copy, LoaderCircle, RefreshCw, Square } from 'lucide-vue-next'
import { connected, message, nameOf, openBrowser, toast } from './board'
import { copy } from './messageActions'

type Service = {
  id: string
  pid: number
  name: string
  executable: string
  source: 'codex' | 'terminal'
  project?: string
  addresses: string[]
}

// One port can have several interface addresses, including IPv6.
function withPorts(service: Service) {
  const byPort = new Map<number, string[]>()
  for (const address of service.addresses) {
    const port = Number(address.slice(address.lastIndexOf(':') + 1))
    const existing = byPort.get(port)
    if (existing) existing.push(address)
    else byPort.set(port, [address])
  }
  const ports = Array.from(byPort, ([number, addresses]) => ({ number, addresses }))
  return { ...service, ports: ports.sort((a, b) => a.number - b.number) }
}

type ListedService = ReturnType<typeof withPorts>
const id = useId()
const services = shallowRef<ListedService[]>([])
const total = computed(() => services.value.reduce((count, s) => count + s.ports.length, 0))
const panel = ref<HTMLElement>()
const confirming = ref<{ id: string; port: number }>()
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
    services.value = result.map(withPorts)
    if (!result.some((s) => s.id === confirming.value?.id)) confirming.value = undefined
    error.value = ''
  } catch (e) {
    error.value = message(e)
    confirming.value = undefined
  } finally {
    busy.value = false
  }
}

function toggle() {
  confirming.value = undefined
  if (panel.value?.matches(':popover-open')) void refresh()
}

async function confirmStop(service: ListedService, port: number) {
  confirming.value = { id: service.id, port }
  await nextTick()
  // Keep the prompt reachable when a process owns many listeners.
  const prompt = panel.value?.querySelector('.confirm')
  prompt?.scrollIntoView({ block: 'nearest' })
  prompt?.querySelector('button')?.focus()
}

async function stop(service: ListedService, port: number) {
  if (
    stopping.value ||
    busy.value ||
    error.value ||
    confirming.value?.id !== service.id ||
    confirming.value.port !== port
  )
    return
  stopping.value = service.id
  try {
    if (service.ports.length > 1) {
      await call('Board.StopPortService', service.id)
      toast('已停止 ' + service.name + ' · 已关闭 ' + service.ports.length + ' 个端口')
    } else {
      await call('Board.StopPort', service.id, port)
      toast('已关闭端口 ' + port)
    }
  } catch (e) {
    toast(message(e))
  } finally {
    confirming.value = undefined
    stopping.value = ''
    await refresh()
  }
}

// Keep tracking surviving services across turns and app-server reconnects.
watch(connected, (ready) => {
  if (ready) void refresh()
})
onMounted(() => {
  void refresh()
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
    :title="error || '查看 Codex 和内置终端启动的端口 · ' + total"
    :aria-label="'运行中的端口 · ' + total"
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
    aria-label="运行中的端口"
    class="ports-panel scroll"
    @toggle="toggle"
  >
    <div class="row heading">
      <h3>运行中的端口</h3>
      <InfoHint label="端口范围" text="仅显示当前实例中由 Codex 和内置终端启动的服务。" />
      <button class="icon ml" title="刷新端口" :disabled="busy || !!stopping" @click="refresh">
        <RefreshCw :class="{ spin: busy }" />
      </button>
    </div>
    <p v-if="error" class="red" role="alert">刷新失败 · {{ error }}</p>
    <p v-else-if="!total" class="ports-empty" role="status">暂未检测到正在监听的端口</p>
    <section v-for="service in services" :key="service.id" class="service">
      <div class="row service-head">
        <span class="source" :class="{ terminal: service.source === 'terminal' }">
          {{ service.source === 'terminal' ? '终端' : 'Codex' }}
        </span>
        <strong v-if="service.project" class="project truncate" :title="service.project">
          {{ nameOf(service.project) }}
        </strong>
        <span class="ml" />
        <strong class="truncate" :title="service.executable">{{ service.name }}</strong>
        <span class="pid">PID {{ service.pid }}</span>
      </div>
      <div v-for="port in service.ports" :key="port.number" class="port">
        <div class="endpoint row">
          <div class="addresses item-list">
            <div v-for="address in port.addresses" :key="address" class="row">
              <button
                class="address mono"
                :title="'复制 http://' + address"
                @click="copy('http://' + address, '地址')"
              >
                <span class="truncate">{{ address }}</span><Copy :size="13" />
              </button>
              <button
                class="icon ml"
                :title="'在浏览器中打开 http://' + address"
                @click="openBrowser('http://' + address)"
              >
                <ArrowUpRight />
              </button>
            </div>
          </div>
          <button
            class="plain stop"
            :disabled="!!stopping || !!error"
            :aria-label="'关闭端口 ' + port.number"
            :title="service.ports.length > 1 ? '与其他端口共用进程，查看关闭范围' : '关闭端口 ' + port.number"
            @click="confirmStop(service, port.number)"
          >
            <Square :size="10" fill="currentColor" />关闭
          </button>
        </div>
        <div v-if="confirming?.id === service.id && confirming.port === port.number" class="confirm">
          <template v-if="service.ports.length > 1">
            <strong>端口 {{ port.number }} 与其他端口共用进程</strong>
            <p>无法单独关闭。停止 {{ service.name }} 将同时关闭以下 {{ service.ports.length }} 个端口。</p>
            <div class="affected mono scroll">{{ service.ports.map((p) => p.number).join('、') }}</div>
          </template>
          <p v-else>确认停止 {{ service.name }} 并关闭端口 {{ port.number }}？</p>
          <div class="row">
            <button class="plain ml" :disabled="!!stopping" @click="confirming = undefined">取消</button>
            <button
              class="plain stop danger"
              :disabled="!!stopping || busy"
              @click="stop(service, port.number)"
            >
              <LoaderCircle v-if="stopping" class="spin" :size="13" />
              {{ service.ports.length > 1 ? '停止整个服务' : '确认关闭' }}
            </button>
          </div>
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
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--green) 12%, transparent);
  color: var(--green);
  font-size: 12px;
  font-weight: 600;
}
.ports-panel {
  position: fixed;
  margin: 0;
  inset: 60px calc(var(--controls, 0px) + 14px) auto auto;
  width: min(374px, 95vw);
  max-height: min(560px, 100dvh - 76px);
  padding: 14px 17px 6px;
  border: 1px solid var(--edge);
  border-radius: var(--radius-card);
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
.heading {
  margin-bottom: 12px;
}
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
.service-head {
  min-height: 29px;
}
.source {
  flex-shrink: 0;
  padding: 2px 7px;
  border-radius: var(--radius-small);
  color: var(--accent);
  background: var(--highlight);
  font-size: 12px;
  font-weight: 550;
}
.source.terminal {
  background: color-mix(in srgb, var(--green) 12%, transparent);
  color: var(--green);
}
.project {
  color: var(--text);
  max-width: 45%;
}
.service strong {
  font-weight: 550;
}
.endpoint {
  margin-top: 5px;
  border-radius: var(--radius-button);
  background: var(--side);
  padding: 2px 4px;
}
.addresses {
  flex: 1;
  min-width: 0;
}
.stop {
  flex-shrink: 0;
  font-size: 12px;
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
  line-height: 1.6;
  margin: 6px 0;
  padding: 10px;
  border: 1px solid color-mix(in srgb, var(--red) 24%, transparent);
  border-radius: var(--radius-button);
  overflow-wrap: anywhere;
}
.confirm strong {
  color: var(--text);
}
.affected {
  color: var(--red);
  max-height: 5em;
  margin-top: 4px;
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
