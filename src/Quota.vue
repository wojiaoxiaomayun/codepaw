<script setup lang="ts">
import { computed, useId } from 'vue'
import { RefreshCw } from 'lucide-vue-next'
import { connected, connecting, now, quota } from './board'
import { calendarDay, timeZone } from './timeZone'

defineProps<{ compact?: boolean }>()
const id = useId()
const periods = computed(() => quota.groups[0]?.windows ?? [])
const remaining = computed(() =>
  periods.value.length ? Math.min(...periods.value.map((w) => w.remaining)) : null,
)
const summary = computed(() => periods.value.map((w) => w.label + '剩余 ' + percent(w.remaining)).join(' · '))
const status = computed(() => {
  if (!connected.value) return connecting.value ? '连接中' : '离线'
  if (quota.error) return summary.value ? '上次数据 · ' + summary.value : '刷新失败'
  if (summary.value) return summary.value
  if (quota.loading) return '读取中'
  return quota.credits ? '查看积分' : '暂无数据'
})

function opened(e: Event) {
  if (connected.value && (e.target as HTMLElement).matches(':popover-open')) quota.refreshIfDue(true)
}
function tone(value: number) {
  return value <= 10 ? 'var(--red)' : value <= 20 ? 'var(--amber)' : 'var(--accent)'
}
function percent(value: number) {
  if (value > 0 && value < 1) return '<1%'
  return Number(value.toFixed(1)) + '%'
}
function time(t: number) {
  return new Date(t).toLocaleTimeString('zh-CN', {
    timeZone: timeZone.value,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
function resetText(t: number) {
  const date = new Date(t)
  const days = (Date.parse(calendarDay(t)) - Date.parse(calendarDay(now.value))) / 86400000
  const day =
    days === 0
      ? '今天'
      : days === 1
        ? '明天'
        : date.toLocaleDateString('zh-CN', { timeZone: timeZone.value, month: 'long', day: 'numeric' })
  return day + ' ' + time(t) + (t <= now.value ? ' · 等待更新' : ' 重置')
}
</script>

<template>
  <button
    class="icon quota-trigger"
    :popovertarget="id"
    aria-label="查看 Codex 额度"
    :aria-description="status"
    :title="'Codex 额度 · ' + status"
  >
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <g stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="11" opacity=".22" />
        <circle
          v-if="remaining !== null"
          cx="12"
          cy="12"
          r="11"
          pathLength="100"
          :stroke-dasharray="remaining + ' 100'"
          transform="rotate(-90 12 12)"
        />
      </g>
      <rect
        x="8.25"
        y="8.25"
        width="7.5"
        height="7.5"
        rx="1.5"
        fill="currentColor"
        opacity=".34"
        transform="rotate(45 12 12)"
      />
    </svg>
  </button>

  <div
    :id="id"
    popover="auto"
    role="dialog"
    aria-label="Codex 额度"
    class="quota-panel scroll"
    :class="{ compact }"
    @toggle="opened"
  >
    <div class="row heading">
      <h3>Codex 额度</h3>
      <span v-if="quota.plan" class="quota-tier truncate">{{ quota.plan }}</span>
      <button
        class="icon ml"
        :disabled="quota.loading || !connected"
        aria-label="刷新额度"
        title="刷新额度"
        @click="quota.refresh()"
      >
        <RefreshCw :class="{ spinning: quota.loading }" />
      </button>
    </div>
    <div v-if="!connected" class="info">
      {{ connecting ? '正在连接本机 Codex…' : 'Codex 已离线，重连后可查看额度。' }}
    </div>
    <template v-else>
      <div v-if="quota.error" role="status" class="info waiting">
        {{ quota.error }}{{ summary ? '下方为上次获取的数据。' : '' }}
      </div>
      <div v-else-if="!summary && !quota.credits" class="info">
        {{ quota.loading ? '正在读取额度…' : '当前账号未返回额度信息。' }}
      </div>
      <section v-for="group in quota.groups" :key="group.id">
        <h4 v-if="quota.groups.length > 1 || group.name !== 'Codex'">{{ group.name }}</h4>
        <div v-for="w in group.windows" :key="w.label" class="window" :style="{ '--bar': tone(w.remaining) }">
          <div class="row">
            {{ w.label }}{{ w.label.endsWith('额度') ? '' : '额度' }}
            <span class="ml left"
              >剩余 <b>{{ percent(w.remaining) }}</b></span
            >
          </div>
          <div
            class="track"
            role="meter"
            :aria-label="w.label + '剩余比例'"
            :aria-valuenow="w.remaining"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <span :style="{ width: w.remaining + '%' }"></span>
          </div>
          <div v-if="w.reset" class="hint" :title="new Date(w.reset).toLocaleString('zh-CN', { timeZone })">
            {{ resetText(w.reset) }}
          </div>
        </div>
      </section>
      <div v-if="quota.credits || quota.resets" class="extras">
        <div v-if="quota.credits" class="row">
          剩余积分<span class="ml">{{ quota.credits }}</span>
        </div>
        <div v-if="quota.resets" class="row">
          可用重置次数<span class="ml">{{ quota.resets }} 次</span>
        </div>
      </div>
      <div v-if="quota.updatedAt" class="row stamp hint">
        <span>{{ quota.loading ? '正在刷新…' : time(quota.updatedAt) + ' 更新' }}</span>
        <span class="ml">本地时间</span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.quota-trigger {
  color: var(--normal);
}
.quota-trigger svg {
  width: 20px;
  height: 20px;
  stroke-width: 2;
}
.quota-trigger:has(+ .quota-panel:popover-open) {
  background: var(--hover);
  color: var(--text);
}
.track {
  display: block;
  height: 5px;
  border-radius: var(--radius-button);
  overflow: hidden;
  background: var(--edge);
}
.track > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--bar);
  transition: width 0.25s ease;
}
.quota-panel {
  margin: 0;
  inset: auto auto 54px 13px;
  width: 316px;
  max-height: calc(100dvh - 70px);
  padding: 16px 19px;
  color: var(--normal);
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius-preview);
  box-shadow: 0 12px 40px #0003;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.quota-panel.compact {
  inset: 60px calc(98px + var(--controls, 0px)) auto auto;
  max-height: calc(100dvh - 76px);
}
.heading h3 {
  font-size: 15px;
  color: var(--text);
  white-space: nowrap;
}
.heading button {
  margin-right: -5px;
}
.heading button svg {
  width: 15px;
  height: 15px;
}
.quota-tier {
  font-size: 11px;
  font-weight: 600;
  background: var(--highlight);
  color: var(--accent);
  padding: 2px 7px;
  border-radius: var(--radius-small);
  max-width: 148px;
}
.info {
  margin-top: 13px;
  line-height: 1.65;
}
section + section,
.extras,
.stamp {
  border-top: 1px solid var(--border);
  margin-top: 16px;
  padding-top: 13px;
}
h4 {
  font-size: 12px;
  color: var(--muted);
  margin: 8px 0 0;
}
.window {
  margin-top: 15px;
}
.window .track {
  margin: 8px 0 6px;
  height: 7px;
}
.hint {
  font-size: 12px;
  color: var(--muted);
}
.left {
  font-size: 12px;
  color: var(--muted);
}
.left b {
  font-size: 15px;
  font-weight: 600;
  color: var(--bar);
  margin-left: 3px;
}
.extras {
  display: grid;
  gap: 7px;
}
.extras .ml {
  color: var(--text);
  font-weight: 500;
}
.spinning {
  animation: spin-quota 1s linear infinite;
}
@keyframes spin-quota {
  to {
    transform: rotate(360deg);
  }
}
</style>
