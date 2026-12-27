<script setup lang="ts">
import { computed, ref, nextTick, onBeforeUnmount, useId } from 'vue'
import { Cable, Check, ChevronDown, Search, X } from 'lucide-vue-next'
import { byId, mcpServers, matches } from './resources'
import { appInChat, appEnabled, selectsApp, appMcpId } from './codepaw'
import { writeStore } from './store'
import { available, countTools, resolveMcp } from './mcp'
import type { Draft } from './draft'
import { message, toast, type Session } from './board'
import McpTools from './McpTools.vue'

const props = defineProps<{ draft: Draft; session?: Session; overflow?: HTMLButtonElement }>()
const id = useId()
const panel = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const search = ref<HTMLInputElement>()
const query = ref('')
const expanded = ref('')
const open = ref(false)
const plan = computed(() => resolveMcp(props.session?.mcp, props.draft))
const appPending = computed(() => appEnabled.value && selectsApp(props.draft))
const appSaved = computed(() => appInChat(props.session?.threadId))
const hasApp = computed(() => appSaved.value || appPending.value)
const appVisible = computed(() => {
  const item = byId(appMcpId)
  return hasApp.value && item && matches(item, query.value)
})
const updatingApp = ref(false)
const count = computed(
  () => Object.values(plan.value.config || {}).filter((x) => x.enabled).length + Number(hasApp.value),
)
const rows = computed(() =>
  mcpServers.value
    .filter((r) => matches(r, query.value))
    .map((r) => {
      const m = r.mcp!
      const enabled = !!plan.value.config?.[r.id]?.enabled
      const dependency = plan.value.deps[r.id]
      return {
        r,
        m,
        enabled,
        dependency: !!dependency,
        tools:
          dependency && dependency.length
            ? available(m).filter((name) => dependency.includes(name))
            : available(m),
        selection: plan.value.selection[r.id] || [],
      }
    }),
)
function set(id: string, choice: string[] | false) {
  const target = props.draft.mcp ? props.draft : props.session || props.draft
  target.mcp = { ...target.mcp, [id]: choice }
  if (choice === false) expanded.value = ''
}
async function disableApp() {
  if (!props.session || !appSaved.value || updatingApp.value) return
  updatingApp.value = true
  try {
    await writeStore('SetCodePawChat', props.session.threadId, false)
    await nextTick()
    position()
  } catch (e) {
    toast(message(e))
  } finally {
    updatingApp.value = false
  }
}
function reset() {
  if (!appPending.value) void disableApp()
  if (props.session) props.session.mcp = undefined
  props.draft.mcp = undefined
  expanded.value = ''
}
function position() {
  const box = (props.overflow || trigger.value)?.getBoundingClientRect()
  const el = panel.value
  if (!el || !box) return
  const up = box.top > innerHeight - box.bottom
  const height = up ? box.top - 20 : innerHeight - box.bottom - 20
  el.style.maxHeight = Math.max(0, height) + 'px'
  el.style.left = Math.max(10, Math.min(box.left, innerWidth - el.offsetWidth - 10)) + 'px'
  el.style.top = up ? 'auto' : box.bottom + 8 + 'px'
  el.style.bottom = up ? innerHeight - box.top + 8 + 'px' : 'auto'
}
function cleanup() {
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', scroll, true)
}
function scroll(e: Event) {
  if (e.target instanceof HTMLElement && trigger.value && e.target.contains(trigger.value)) position()
}
async function toggled() {
  open.value = !!panel.value?.matches(':popover-open')
  cleanup()
  query.value = ''
  expanded.value = ''
  if (!open.value) return
  await nextTick()
  position()
  window.addEventListener('resize', position)
  window.addEventListener('scroll', scroll, true)
  search.value?.focus({ preventScroll: true })
}
onBeforeUnmount(cleanup)
defineExpose({ count, show: () => panel.value?.showPopover() })
</script>
<template>
  <button
    v-show="!overflow"
    ref="trigger"
    type="button"
    class="icon mcp-trigger"
    :class="{ accent: count || open }"
    :popovertarget="id"
    :aria-expanded="open"
    :aria-label="'MCP 服务 · 已启用 ' + count"
    :title="'MCP 服务 · 已启用 ' + count"
  >
    <Cable :size="16" /><span v-if="count">{{ count }}</span>
  </button>
  <div popover="auto" :id="id" ref="panel" class="mcp-panel" @toggle="toggled" @keydown.stop>
    <div class="row top">
      <strong>MCP 服务</strong><span>已启用 {{ count }}</span
      ><button type="button" class="icon ml" title="关闭" @click="panel?.hidePopover()"><X /></button>
    </div>
    <div class="row searchbar" v-if="mcpServers.length">
      <Search :size="15" /><input
        ref="search"
        aria-label="搜索 MCP 服务"
        placeholder="搜索服务或工具"
        v-model="query"
      />
    </div>
    <div class="scroll services">
      <div v-if="appVisible" class="service">
        <div class="row service-head">
          <button
            type="button"
            class="service-toggle"
            aria-pressed="true"
            :disabled="appPending || updatingApp || session?.starting"
            :title="appPending ? '如需关闭，请先移除草稿中的 $codepaw' : '在此会话关闭 CodePaw'"
            @click="disableApp"
          >
            <span class="tick"><Check :size="14" /></span>
            <span class="service-label">
              <span>CodePaw</span>
              <small>{{ appPending ? '随 $codepaw 启用' : '内置技能 · 点击关闭本会话授权' }}</small>
            </span>
          </button>
        </div>
      </div>
      <div class="service" v-for="{ r, m, enabled, dependency, tools, selection } in rows" :key="r.id">
        <div class="row service-head">
          <button
            class="service-toggle"
            type="button"
            :disabled="dependency"
            :aria-pressed="enabled"
            :title="dependency ? '由引用的资源或技能启用' : r.name"
            @click="set(r.id, enabled ? false : [])"
          >
            <span class="tick"><Check v-if="enabled" :size="14" /></span>
            <span class="service-label">
              <span class="truncate">{{ r.name }}</span>
              <small
                >{{ dependency ? '随引用启用' : m.global ? '全局默认' : m.transport.toUpperCase() }} ·
                {{ countTools(m, selection) }}</small
              >
            </span>
          </button>
          <button
            v-if="enabled && tools.length"
            type="button"
            class="icon"
            :title="'选择工具 · ' + r.name"
            :aria-expanded="expanded === r.id"
            @click="expanded = expanded === r.id ? '' : r.id"
          >
            <ChevronDown />
          </button>
        </div>
        <McpTools
          v-if="expanded === r.id && enabled"
          :tools="tools"
          :value="selection"
          :label="r.name + ' 工具'"
          @change="set(r.id, $event)"
        />
      </div>
      <p v-if="!rows.length && !appVisible">
        {{ mcpServers.length ? '没有匹配的服务' : '前往「资源库 → MCP 服务」新建或从 Codex 导入。' }}
      </p>
    </div>
    <div v-if="mcpServers.length || hasApp" class="row note">
      <span>{{
        plan.error || (session?.active ? '本轮结束后切换，后续消息生效' : '随会话保留，下次发送时连接')
      }}</span>
      <button v-if="mcpServers.length" type="button" class="plain ml" :disabled="updatingApp" @click="reset">
        恢复默认
      </button>
    </div>
  </div>
</template>
<style scoped>
.mcp-trigger {
  position: relative;
  flex: none;
}
.mcp-trigger span {
  position: absolute;
  top: -3px;
  right: -4px;
  min-width: 14px;
  padding: 0 3px;
  line-height: 14px;
  border-radius: var(--radius-option);
  background: var(--accent);
  font-size: 10px;
  color: var(--ink);
}
.mcp-panel {
  position: fixed;
  inset: auto;
  margin: 0;
  width: min(366px, calc(100vw - 24px));
  max-width: none;
  border: 1px solid var(--edge);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow);
  border-radius: var(--radius-card);
  padding: 14px;
  overflow: hidden;
  white-space: normal;
}
.mcp-panel:popover-open {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.mcp-panel .top,
.note,
.service-head {
  gap: 8px;
  flex: none;
}
.top strong {
  font-size: 16px;
}
.top span,
.note,
.service-label small,
.services p {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.55;
}
.mcp-panel .searchbar {
  width: 100%;
  flex: none;
}
.mcp-panel .searchbar input {
  min-width: 0;
  flex: 1;
  font-size: 14px;
}
.services {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  overscroll-behavior: contain;
  padding: 3px;
}
.service {
  flex: none;
}
.service-toggle {
  min-width: 0;
  flex: 1;
  justify-content: flex-start;
  gap: 12px;
  padding: 9px 10px;
  font-size: 15px;
  color: var(--text);
  text-align: left;
}
.service-toggle:disabled {
  opacity: 1;
}
.tick {
  border: 1px solid var(--edge);
  width: 17px;
  height: 17px;
  border-radius: var(--radius-chip);
  flex: none;
  display: grid;
  place-items: center;
}
.service-toggle[aria-pressed='true'] .tick {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--ink);
}
.service-label {
  min-width: 0;
  display: grid;
  gap: 4px;
}
.service-head .icon[aria-expanded='true'] {
  transform: rotate(180deg);
}
.service :deep(.mcp-tools) {
  background: var(--side);
  padding: 10px;
  border-radius: var(--radius-item);
  margin-top: 6px;
}
.note {
  border-top: 1px solid var(--border);
  padding-top: 10px;
}
.note .plain {
  font-size: 13px;
  flex: none;
  color: var(--accent);
}
</style>
