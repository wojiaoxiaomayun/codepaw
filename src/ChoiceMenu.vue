<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch, type Component } from 'vue'
import { Check, ChevronDown, Layers3, RefreshCw, Search, X } from 'lucide-vue-next'

export type Choice = {
  value: string
  label: string
  hint?: string
  keywords?: string
  tag?: string
  icon?: Component
  caution?: boolean
  disabled?: boolean
  group?: { id: string; name: string; color: string }
}
const props = defineProps<{
  label: string
  kind:
    | 'model'
    | 'effort'
    | 'access'
    | 'thread'
    | 'branch'
    | 'project'
    | 'concurrency'
    | 'field'
    | 'suggestions'
    | 'role'
  searchPlaceholder?: string
  matchWidth?: boolean
  triggerClass?: string
  options: Choice[]
  value: string
  caption?: string
  disabled?: boolean
  form?: boolean
  compact?: boolean
  status?: string
  busy?: boolean
  more?: boolean
}>()
const emit = defineEmits<{
  open: []
  change: [value: string]
  search: [query: string]
  more: []
  dismiss: []
  refresh: []
}>()
const id = useId()
const trigger = ref<HTMLButtonElement>(),
  headerButton = ref<HTMLButtonElement>(),
  menu = ref<HTMLDivElement>(),
  search = ref<HTMLInputElement>()
const shown = ref(false),
  query = ref(''),
  cursor = ref(0)
const selected = computed(() => props.options.find((o) => o.value === props.value))
const dynamic = computed(() =>
  ['thread', 'branch', 'project', 'field', 'suggestions', 'role'].includes(props.kind),
)
const searchable = computed(
  () =>
    !!props.searchPlaceholder ||
    props.kind === 'role' ||
    props.kind === 'thread' ||
    props.kind === 'branch' ||
    props.kind === 'project' ||
    (props.kind === 'model' && props.options.length > 5),
)
const searchLabel = computed(() => {
  if (props.searchPlaceholder) return props.searchPlaceholder
  if (props.kind === 'role') return '搜索角色'
  if (props.kind === 'thread') return '搜索本项目会话'
  if (props.kind === 'project') return '搜索分组、项目或路径'
  if (props.kind === 'branch') return '搜索分支'
  return '搜索模型'
})
const choices = computed(() => {
  if (props.kind === 'thread') return props.options
  const q = query.value.trim().toLowerCase()
  if (!q) return props.options
  const searchHint = props.kind === 'field' || props.kind === 'role'
  return props.options.filter((o) =>
    [o.label, searchHint ? o.hint : o.value, o.group?.name, o.tag, o.keywords].some((v) =>
      v?.toLowerCase().includes(q),
    ),
  )
})
function optionTitle(option: Choice) {
  if (props.kind === 'project') return option.value || option.label
  if (['thread', 'branch', 'field'].includes(props.kind)) return option.label
}
const caption = computed(() => props.caption || selected.value?.label || props.value || props.label)
let placedAt: DOMRect | undefined
function place() {
  if (!trigger.value || !menu.value || !menu.value.matches(':popover-open')) return
  const box = trigger.value.getBoundingClientRect(),
    panel = menu.value
  placedAt = box
  if (props.kind === 'field')
    panel.style.width = Math.min(innerWidth - 20, Math.max(box.width, props.matchWidth ? 112 : 216)) + 'px'
  // Keep the draft visible while choosing text to insert.
  const composer = props.kind === 'suggestions' ? trigger.value.closest('.composer')?.getBoundingClientRect() : null
  const anchor = composer || box
  if (composer) panel.style.width = Math.min(innerWidth - 20, 414, Math.max(250, composer.width)) + 'px'
  const above = anchor.top - 18,
    below = innerHeight - anchor.bottom - 18
  const upward = above > below && (props.form || props.compact || below < panel.offsetHeight)
  panel.style.maxHeight = Math.max(0, Math.min(innerHeight - 20, upward ? above : below)) + 'px'
  const left = composer
    ? Math.max(composer.left, Math.min(box.left, composer.right - panel.offsetWidth))
    : props.form ? box.right - panel.offsetWidth : box.left
  panel.style.left = Math.max(10, Math.min(left, innerWidth - panel.offsetWidth - 10)) + 'px'
  const top = upward ? anchor.top - panel.offsetHeight - 7 : anchor.bottom + 7
  panel.style.top = Math.max(10, Math.min(top, innerHeight - panel.offsetHeight - 10)) + 'px'
}
function setCursor(i: number) {
  cursor.value = i
  const item = menu.value?.querySelector<HTMLElement>('[data-index="' + i + '"]')
  item?.scrollIntoView({ block: 'nearest' })
}
async function open() {
  const el = menu.value
  if (!el || props.disabled) return
  if (el.matches(':popover-open')) {
    close()
    return
  }
  query.value = ''
  shown.value = true
  emit('open')
  await nextTick()
  el.style.maxHeight = ''
  el.showPopover()
  place()
  ;(search.value || el).focus({ preventScroll: true })
  setCursor(
    Math.max(
      0,
      choices.value.findIndex((o) => o.value === props.value),
    ),
  )
  window.addEventListener('resize', place)
  window.addEventListener('scroll', outsideScroll, true)
}
// Native light dismissal closes the popover before the queued toggle event.
// Update the trigger in the same interaction, including outside clicks.
function beforeToggle(event: Event) {
  if ((event as ToggleEvent).newState === 'closed') cleanup()
}
function cleanup() {
  if (shown.value) emit('dismiss')
  shown.value = false
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', outsideScroll, true)
}
function outsideScroll(e: Event) {
  if (!(e.target instanceof Node) || menu.value?.contains(e.target)) return
  // Streaming output can scroll a different pane without moving this menu.
  if (e.target instanceof HTMLElement && trigger.value && !e.target.contains(trigger.value)) return
  // Focus can queue a scroll event before the menu opens, delivered after placement.
  const anchor = trigger.value?.getBoundingClientRect()
  if (anchor && anchor.top === placedAt?.top && anchor.left === placedAt.left) return
  // A card can still be scrolling into view when its dropdown is opened.
  if (props.kind === 'thread' && e.target instanceof HTMLElement && anchor) {
    const bounds = e.target.getBoundingClientRect()
    if (anchor.top < bounds.bottom && anchor.bottom > bounds.top) return place()
  }
  close(false)
}
function close(restore = true) {
  menu.value?.hidePopover()
  cleanup()
  if (restore) trigger.value?.focus({ preventScroll: true })
}
function pick(option?: Choice) {
  if (!option || props.disabled || option.disabled) return
  if (props.kind === 'project' || props.value !== option.value) emit('change', option.value)
  close()
}
function refresh() {
  menu.value?.focus({ preventScroll: true })
  emit('refresh')
}
function clearSearch() {
  query.value = ''
  search.value?.focus({ preventScroll: true })
}
function keys(e: KeyboardEvent) {
  if (e.isComposing) return
  const count = choices.value.length
  const onButton = e.target === headerButton.value
  const listFocus = search.value || menu.value
  if (onButton && (e.key === 'Enter' || e.key === ' ')) {
    e.stopPropagation()
    return
  }
  if (e.key === 'Tab') {
    if (headerButton.value && onButton === e.shiftKey) {
      e.preventDefault()
      ;(onButton ? listFocus : headerButton.value)?.focus({ preventScroll: true })
      return
    }
    close()
    return
  }
  if (!['Escape', 'Enter', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(e.key)) return
  if (e.target === search.value && [' ', 'Home', 'End'].includes(e.key)) return
  e.stopPropagation()
  e.preventDefault()
  if (e.key === 'Escape') close()
  else if (e.key === 'Enter' || e.key === ' ') pick(choices.value[cursor.value])
  else if (count) {
    if (onButton) listFocus?.focus({ preventScroll: true })
    setCursor(
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? count - 1
          : (cursor.value + (e.key === 'ArrowUp' ? -1 : 1) + count) % count,
    )
  }
}
watch(
  query,
  () => {
    setCursor(0)
    place()
  },
  { flush: 'post' },
)
watch([shown, query], ([visible, value]) => {
  if (visible && props.kind === 'thread') emit('search', value.trim())
})
watch(
  [() => props.options, () => props.status, () => props.more, () => props.busy],
  () => {
    if (!shown.value || !dynamic.value) return
    if (cursor.value >= choices.value.length) setCursor(0)
    place()
  },
  { flush: 'post' },
)
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled && shown.value) close(false)
  },
)
onBeforeUnmount(cleanup)
defineExpose({ open })
</script>

<template>
  <button
    ref="trigger"
    type="button"
    :class="
      triggerClass || [
        'control',
        'choice-trigger',
        kind,
        { caution: selected?.caution, expanded: shown, form, compact },
      ]
    "
    :title="kind === 'project' ? value || label : label + ' · ' + caption"
    :aria-label="kind === 'project' ? label : label + ' · ' + caption"
    :disabled="disabled"
    :aria-expanded="shown"
    aria-haspopup="listbox"
    :aria-controls="id"
    :popovertarget="id + '-panel'"
    @click.prevent="open"
    @keydown.down.prevent="open"
    @keydown.up.prevent="open"
  >
    <slot>
      <component v-if="!compact && selected?.icon" :is="selected.icon" :size="15" />
      <span v-if="!compact" class="truncate">{{ caption }}</span>
      <ChevronDown class="arrow" :size="13" />
    </slot>
  </button>
  <div
    :id="id + '-panel'"
    popover="auto"
    ref="menu"
    class="choice-panel"
    :class="kind + '-panel'"
    tabindex="-1"
    @beforetoggle="beforeToggle"
    @keydown="keys"
  >
    <template v-if="shown || !dynamic">
      <div v-if="searchable" class="choice-search" :class="{ searchbar: kind === 'role' }">
        <Search :size="15" />
        <input
          ref="search"
          v-model="query"
          :placeholder="searchLabel"
          :aria-label="searchLabel"
          role="combobox"
          aria-expanded="true"
          :aria-controls="id"
          :aria-activedescendant="choices.length ? id + '-' + cursor : undefined"
        />
        <button
          v-if="kind === 'role' && query"
          ref="headerButton"
          class="icon"
          type="button"
          aria-label="清空角色搜索"
          @mousedown.prevent
          @click="clearSearch"
        >
          <X />
        </button>
      </div>
      <div v-else class="choice-heading">
        {{ label }}
        <template v-if="kind === 'suggestions'">
          <button
            v-if="!busy"
            ref="headerButton"
            type="button"
            class="plain refresh-predictions ml"
            aria-label="刷新预测"
            @mousedown.prevent
            @click="refresh"
          >
            <RefreshCw :size="13" />刷新
          </button>
          <span v-else-if="choices.length" class="ml" role="status"><slot name="loading" /></span>
        </template>
      </div>
      <div
        :id="id"
        role="listbox"
        :aria-label="label"
        class="choices menu-list scroll"
        :aria-busy="busy"
        :aria-activedescendant="choices.length ? id + '-' + cursor : undefined"
      >
        <template v-for="(opt, i) in choices" :key="opt.value">
          <div
            v-if="opt.group && opt.group.id !== choices[i - 1]?.group?.id"
            class="choice-group row"
            role="presentation"
          >
            <Layers3 :size="14" :style="{ color: opt.group.color }" />
            <span class="truncate">{{ opt.group.name }}</span>
          </div>
          <div
            v-if="kind === 'role' && opt.icon && i > 0 && !choices[i - 1].icon"
            class="role-divider"
            role="presentation"
          />
          <button
            :id="id + '-' + i"
            :data-index="i"
            type="button"
            tabindex="-1"
            role="option"
            :disabled="opt.disabled"
            :aria-selected="opt.value === value"
            :title="optionTitle(opt)"
            class="choice-row"
            :class="{
              pointed: cursor === i && !opt.disabled,
              caution: opt.caution,
              'role-action': kind === 'role' && opt.icon,
            }"
            @pointermove="cursor = i"
            @mousedown.prevent
            @click="pick(opt)"
          >
            <slot name="leading" :option="opt">
              <component v-if="opt.icon" :is="opt.icon" :size="17" class="choice-symbol" />
            </slot>
            <span class="choice-copy">
              <span class="row">
                <span class="truncate" :data-overflow-tip="kind === 'role' ? opt.label : undefined">
                  {{ opt.label }}
                </span>
                <small v-if="opt.tag" class="choice-tag">{{ opt.tag }}</small>
              </span>
              <small
                v-if="opt.hint"
                class="choice-note"
                :data-overflow-tip="kind === 'role' ? opt.hint : undefined"
              >
                {{ opt.hint }}
              </small>
            </span>
            <Check v-if="value === opt.value" class="choice-check" :size="16" :stroke-width="2.5" />
          </button>
        </template>
        <div class="no-rows" v-if="kind === 'project' && !options.length">请先从侧栏添加项目文件夹</div>
        <div class="no-rows" v-else-if="kind === 'role' && !choices.length && !status">没有匹配的角色</div>
        <div class="no-rows" v-else-if="kind === 'field' && !choices.length && !status">
          {{ query ? '没有匹配项' : '暂无可选项' }}
        </div>
        <div class="no-rows" v-else-if="!choices.length && !status && !busy">
          没有匹配的{{
            kind === 'project' ? '项目' : kind === 'thread' ? '会话' : kind === 'branch' ? '分支' : '模型'
          }}
        </div>
      </div>
      <div v-if="busy && !choices.length" class="choice-status loading" role="status">
        <slot name="loading" />
      </div>
      <div v-else-if="status" class="choice-status" role="status">{{ status }}</div>
      <button v-else-if="more" type="button" class="plain more" @click="emit('more')">加载更多会话</button>
    </template>
  </div>
</template>

<style scoped>
button.choice-trigger {
  gap: 6px;
  min-height: 26px;
  flex-shrink: 0;
  padding: 5px 8px;
  border-radius: var(--radius-trigger);
  font-variant-numeric: tabular-nums;
}
button.choice-trigger.model {
  flex-shrink: 1;
}
button.choice-trigger.session-access {
  min-height: 0;
  padding: 0;
}
button.session-access[aria-expanded='true']:not(.caution) {
  color: var(--accent);
  background: var(--selected);
}
button.choice-trigger.field {
  width: 100%;
  min-width: 0;
  justify-content: flex-start;
  border: 1px solid var(--edge);
  color: var(--text);
  background: var(--side);
  padding: 9px 11px;
  border-radius: var(--radius-field);
  line-height: 1.55;
  font-size: 13px;
  gap: 8px;
}
button.choice-trigger.field:hover {
  background: var(--hover);
}
button.choice-trigger.field:focus-visible,
button.choice-trigger.field.expanded {
  border-color: var(--accent);
}
.field .arrow {
  margin-left: auto;
}
.field-panel .choice-note {
  overflow-wrap: anywhere;
}
button.choice-trigger.branch {
  flex-shrink: 1;
  max-width: min(46%, 276px);
  color: var(--normal);
  background: var(--raised);
}
.branch-panel {
  width: min(330px, calc(100vw - 20px));
}
.branch-panel .choice-tag {
  flex-shrink: 0;
}
.branch-panel:has(.choice-row:disabled) .choice-status {
  font-size: 13px;
  color: var(--amber);
  background: color-mix(in srgb, var(--amber) 8%, transparent);
  border-radius: var(--radius-option);
}
button.choice-trigger.form {
  margin-left: auto;
  padding: 7px 10px;
  max-width: 79%;
  color: var(--normal);
  background: var(--raised);
  gap: 8px;
}
button.choice-trigger.form:hover,
button.choice-trigger.expanded {
  background: var(--hover);
  color: var(--text);
}
button.choice-trigger.caution {
  color: var(--amber);
  background: color-mix(in srgb, var(--amber) 9%, transparent);
}
button.choice-trigger:disabled {
  opacity: 0.82;
}
.arrow {
  color: var(--muted);
  transition: transform 0.15s;
}
.choice-trigger.expanded .arrow {
  transform: rotate(180deg);
}
.choice-panel {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 5px;
  box-sizing: border-box;
  outline: none;
  width: min(288px, calc(100vw - 20px));
  border: 1px solid var(--edge);
  border-radius: var(--radius-popover);
  color: var(--normal);
  background: var(--surface);
  font-size: 13px;
  line-height: 1.48;
  box-shadow:
    0 14px 45px #0003,
    0 3px 10px #0002;
  overflow: hidden;
}
.choice-panel:popover-open {
  display: flex;
  flex-direction: column;
}
.access-panel {
  width: min(315px, calc(100vw - 20px));
}
.project-panel {
  width: min(342px, calc(100vw - 20px));
}
.project-panel .choices {
  max-height: min(48vh, 450px);
}
.choice-group {
  padding: 9px 10px 5px;
  font-size: 12px;
  font-weight: 550;
  color: var(--muted);
}
.choice-group:not(:first-child) {
  margin-top: 4px;
  border-top: 1px solid var(--border);
}
.project-panel .choice-note {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.thread-panel {
  width: min(350px, calc(100vw - 20px));
}
.suggestions-panel .choice-copy .truncate {
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
.suggestions-panel .choice-heading {
  min-height: 36px;
  padding: 4px 5px 4px 9px;
  margin-bottom: 5px;
  flex-wrap: wrap;
}
.suggestions-panel .loading {
  padding: 10px 8px 22px;
  font-size: 13px;
}
button.refresh-predictions {
  gap: 6px;
  padding: 5px 8px;
  min-height: 28px;
  font-size: 12px;
  color: var(--accent);
}
.suggestions-panel .choice-symbol {
  color: var(--accent);
}
.thread-panel .choice-row {
  padding-block: 9px;
}
.choice-status,
.more {
  margin-top: var(--item-gap);
  padding: 8px;
  text-align: center;
  color: var(--muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.effort-panel {
  width: 205px;
}
.concurrency-panel {
  width: 134px;
}
.choice-search,
.choice-heading {
  display: flex;
  align-items: center;
  color: var(--muted);
  gap: 9px;
  padding: 8px 9px 10px;
  font-size: 12px;
}
.choice-search {
  margin: 0 3px 5px;
  padding: 8px 7px 11px;
  border-bottom: 1px solid var(--border);
}
.choice-search input {
  font-size: 13px;
  width: 100%;
  color: var(--text);
}
.choices {
  overscroll-behavior: contain;
  max-height: 330px;
  min-height: 0;
}
button.choice-row {
  position: relative;
  justify-content: start;
  gap: 10px;
  text-align: left;
  white-space: normal;
  width: 100%;
  min-height: 36px;
  border-radius: var(--radius-option);
  padding: 8px 10px;
  color: var(--normal);
}
.choice-copy {
  min-width: 0;
  flex: 1;
}
.choice-row .choice-symbol {
  color: var(--muted);
}
button.choice-row.pointed {
  background: var(--hover);
  color: var(--text);
}
button.choice-row:disabled {
  color: var(--muted);
  opacity: 0.65;
  cursor: not-allowed;
  background: none;
}
button.choice-row[aria-selected='true'] {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  color: var(--accent);
}
button.choice-row[aria-selected='true'] .choice-symbol {
  color: inherit;
}
button.choice-row.caution .choice-symbol,
button.choice-row.caution .row {
  color: var(--amber);
}
button.choice-row.caution[aria-selected='true'] {
  color: var(--amber);
  background: color-mix(in srgb, var(--amber) 9%, transparent);
}
button.choice-row[aria-selected='true'].pointed {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 16%, transparent);
}
.choice-tag {
  font-size: 10px;
  line-height: 1.6;
  padding: 0 5px;
  color: var(--muted);
  background: var(--raised);
  border: 1px solid var(--edge);
  border-radius: var(--radius-chip);
  white-space: nowrap;
}
.choice-note {
  display: block;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.55;
  margin-top: 3px;
}
.choice-check {
  margin-left: auto;
}
.role-panel {
  width: min(360px, calc(100vw - 20px));
  padding: 7px;
}
.role-panel .choice-search {
  margin: 2px 2px 8px;
  padding: 0 9px;
  min-height: 34px;
  font-size: 13px;
}
.role-panel .choice-search .icon {
  width: 22px;
  height: 22px;
}
.role-panel .choices {
  max-height: min(52vh, 420px);
}
.role-panel .choice-row {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 16px;
  gap: 11px;
}
.role-panel .choice-row:not(.role-action) .choice-copy > .row {
  font-size: 14px;
  font-weight: 550;
  line-height: 20px;
}
.role-panel .choice-note {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-wrap: pretty;
  margin-top: 2px;
  font-size: 12.5px;
  line-height: 1.5;
}
.role-panel .choice-row:has(.choice-note) {
  align-items: flex-start;
}
.role-panel .choice-row:has(.choice-note) .choice-check {
  margin-top: 2px;
}
.role-divider {
  height: 1px;
  margin: 7px 8px;
  background: var(--border);
}
.role-panel .role-action :deep(.choice-symbol) {
  justify-self: center;
  color: var(--muted);
}
@container (max-width:400px) {
  .choice-trigger.access:not(.caution) span,
  .choice-trigger.access .arrow,
  .choice-trigger.model > svg:first-child {
    display: none;
  }
}
@container (max-width:325px) {
  .choice-trigger.effort .arrow,
  .choice-trigger.access span,
  .choice-trigger.effort > svg:first-child {
    display: none;
  }
  button.choice-trigger {
    gap: 3px;
  }
}
</style>
