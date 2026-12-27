<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { call } from 'mygo-runtime'
import { RefreshCw, X } from 'lucide-vue-next'
import { message } from './board'
import { avatarOf } from './roles'
import { byId } from './resources'
import { validateParam, type Values } from './parameters'
import {
  calculateRole,
  changedRole,
  previewValues,
  rememberPreview,
  reviewing,
  type Prepared,
  type TurnPlan,
} from './roleTurns'
import ParameterField from './ParameterField.vue'
import RoleAvatar from './RoleAvatar.vue'

const props = defineProps<{ review: NonNullable<typeof reviewing.value> }>()
const dialog = ref<HTMLDialogElement>()
const data = shallowRef<Prepared>()
const values = ref<Values>(previewValues(props.review.draft, props.review.role.id))
const busy = ref(false),
  error = ref(''),
  notice = ref(props.review.notice),
  dirty = ref(false)
const active = ref('实际内容'),
  entry = ref(''),
  body = ref('')
const role = computed(() => data.value?.role || props.review.role)
const plan = computed(() => data.value?.plan)
const changed = computed(() => !!plan.value && changedRole({ ...role.value, versions: plan.value.versions }))
const tools = computed(() => {
  const prepared = data.value
  if (!prepared) return []
  const list: string[] = []
  for (const [id, spec] of Object.entries(prepared.mcp.config || {})) {
    const item = byId(id)
    if (!spec.enabled || !item?.mcp) continue
    const sources: string[] = []
    if (props.review.draft || props.review.task) {
      if (props.review.session?.mcp?.[id] || props.review.draft?.mcp?.[id]) sources.push('手选')
      else if (item.mcp.global) sources.push('全局')
      if (prepared.mcp.deps[id]) sources.push('消息附件')
    }
    if (prepared.plan.tools[id] && !props.review.task) sources.push(role.value.name)
    if (!sources.length && !prepared.plan.tools[id]) continue
    const scope = spec.tools.length ? spec.tools : item.mcp.allowed
    list.push(
      item.name +
        ' · ' +
        (scope?.join('、') || '服务默认范围') +
        (sources.length ? '（' + sources.join('、') + '）' : ''),
    )
  }
  if (prepared.app)
    list.push(
      props.review.task
        ? 'CodePaw · ' + (props.review.task.appAccess === 'todos' ? '只读并允许新增待办' : '只读')
        : 'CodePaw · 当前会话已授权或直接选择',
    )
  return list
})
const preview = computed(() => {
  const parts =
    data.value?.input.map(
      (p) => p.text || (p.type === 'image' ? '[图片]' : '[技能] ' + p.name + ' · ' + p.path),
    ) || []
  return [...parts, plan.value?.text].join('\n\n')
})
const problem = computed(() => error.value || plan.value?.problem || data.value?.mcp.error)
function setValue(name: string, value: string) {
  values.value[name] = value
  dirty.value = true
}
function reset() {
  values.value = {}
  void refresh()
}
function close(accepted?: Prepared) {
  dialog.value?.close()
  reviewing.value = undefined
  props.review.submit?.(accepted)
  if (props.review.submit && !accepted && props.review.session) {
    document
      .getElementById(props.review.session.key)
      ?.querySelector<HTMLElement>('.composer .ProseMirror, .composer textarea')
      ?.focus({ preventScroll: true })
  }
}
async function refresh(submit = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  entry.value = ''
  body.value = ''
  try {
    const previous = data.value
    const result = await calculateRole(props.review, { ...values.value })
    if (!dialog.value?.open) return
    const different =
      !!previous &&
      (previous.role.revision !== result.role.revision ||
        JSON.stringify(previous.plan.versions) !== JSON.stringify(result.plan.versions) ||
        previous.mcp.key !== result.mcp.key)
    data.value = result
    dirty.value = false
    if (different) notice.value = '资料或工具已变化，请核对新版'
    else if (previous) notice.value = ''
    if (props.review.draft) rememberPreview(props.review.draft, result)
    if (submit && !different && !problem.value) {
      for (const field of result.plan.fields) validateParam(field, field.value, true)
      if (result.plan.fields.some((f) => !previous?.plan.fields.some((p) => p.name === f.name))) return
      close(result)
    }
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
async function read(key: string) {
  if (!data.value) return
  entry.value = key
  body.value = ''
  try {
    const result = await call<TurnPlan>('Board.PreviewRoleTurn', { ...data.value.req, read: key })
    if (entry.value === key) body.value = result.body || '（空白资料）'
  } catch (e) {
    if (entry.value === key) body.value = message(e)
  }
}
onMounted(() => {
  dialog.value?.showModal()
  void refresh()
})
</script>
<template>
  <dialog ref="dialog" class="lib-dialog role-preview scroll" aria-label="本轮预览" @cancel.prevent="close()">
    <div class="row review-head">
      <RoleAvatar :avatar="avatarOf(role)" :size="36" />
      <h2 class="truncate">{{ role.name }}</h2>
      <span class="lib-muted">版本 {{ role.revision.slice(0, 8) }}</span>
      <button class="icon ml" title="关闭预览" @click="close()"><X /></button>
    </div>
    <div v-if="notice || changed" class="lib-danger" role="status">
      {{ changed ? '角色资料已更新，请重新计算' : notice }}
    </div>
    <div v-if="plan?.fields.length" class="parameter-grid lib-form" :inert="busy">
      <div v-for="field in plan.fields" :key="field.name" class="field">
        <strong>{{ field.name }}{{ field.required ? ' *' : '' }}</strong>
        <ParameterField
          :param="field"
          :model-value="values[field.name] ?? field.value"
          @update:model-value="setValue(field.name, $event)"
        />
      </div>
    </div>
    <div v-if="problem" class="lib-danger" role="alert">{{ problem }}</div>
    <div v-if="plan" class="review-body">
      <nav class="item-list">
        <button
          v-for="(count, label) in {
            实际内容: preview.length + ' 字符',
            按需资料: plan.demand.length + ' 项',
            工具: tools.length + ' 项',
          }"
          :key="label"
          class="plain"
          :class="{ picked: active === label }"
          @click="active = label"
        >
          {{ label }} <small>{{ count }}</small>
        </button>
      </nav>
      <div class="document scroll" :key="active">
        <pre v-if="active === '实际内容'">{{ preview }}</pre>
        <template v-else-if="active === '按需资料'">
          <p v-if="!plan.demand.length" class="lib-muted">没有按需资料</p>
          <button
            v-for="item in plan.demand"
            :key="item.key"
            class="plain demand"
            :class="{ picked: entry === item.key }"
            @click="read(item.key)"
          >
            {{ item.key }} · {{ item.name }}
          </button>
          <pre v-if="entry">{{ body }}</pre>
        </template>
        <template v-else>
          <p v-if="!tools.length" class="lib-muted">没有启用工具</p>
          <p v-for="line in tools" :key="line">
            <strong>{{ line }}</strong>
          </p>
          <p v-for="source in plan.sources" :key="source">{{ source }}</p>
        </template>
      </div>
    </div>
    <div class="row footbar">
      <button class="plain" v-if="plan?.fields.length || error" :disabled="busy" @click="reset">
        重置参数
      </button>
      <button class="secondary" :disabled="busy" @click="refresh()">
        <RefreshCw :size="14" />{{ dirty ? '更新预览' : '重新计算' }}
      </button>
      <button class="plain ml" @click="close()">{{ review.submit ? '取消' : '返回编辑' }}</button>
      <button
        v-if="review.submit"
        class="primary"
        :disabled="busy || !plan || changed || (!dirty && !!problem)"
        @click="refresh(true)"
      >
        {{ review.action || '发送消息' }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
.role-preview {
  width: min(890px, 95vw);
  overflow-wrap: anywhere;
}
.review-head,
.footbar {
  gap: 8px;
  flex-wrap: wrap;
}
.review-head h2 {
  max-width: 60%;
}
.parameter-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(250px, 100%), 1fr));
  gap: 12px;
  margin: 12px 0;
}
.field {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.review-body {
  display: grid;
  grid-template-columns: 145px minmax(0, 1fr);
  min-height: 200px;
  margin: 14px 0;
  border: 1px solid var(--edge);
  border-radius: var(--radius-card);
}
nav.item-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: var(--raised);
  border-radius: var(--radius-card);
}
nav button {
  display: flex;
  align-items: start;
  flex-direction: column;
  gap: 5px;
  padding: 10px;
}
small {
  color: var(--muted);
}
.document {
  height: min(49vh, 520px);
  padding: 16px;
}
pre {
  white-space: pre-wrap;
  font: inherit;
  line-height: 1.65;
  user-select: text;
  margin: 0;
}
button.demand {
  display: flex;
  white-space: normal;
  text-align: left;
  margin-bottom: 8px;
  padding: 8px;
}
@media (max-width: 620px) {
  .role-preview {
    padding: 0 12px;
  }
  .review-body {
    grid-template-columns: 100%;
  }
  nav.item-list {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 6px;
    padding: 6px;
  }
  nav button {
    padding: 6px;
    flex: auto;
  }
}
</style>
