<script setup lang="ts">
import { computed, inject, onMounted, ref } from 'vue'
import { ChevronDown, Plus, X } from 'lucide-vue-next'
import { message, toast } from './board'
import { replySessionKey } from './replyRole'
import { avatarOf, cloneRole, groupOf, openRole, roles } from './roles'
import { writeStore } from './store'
import { byId, expandResources, type Resource } from './resources'
import { completeParameters } from './parameters'
import RoleAvatar from './RoleAvatar.vue'
import ChoiceMenu from './ChoiceMenu.vue'
const props = defineProps<{ item: Resource; reply?: boolean; preferred?: string }>()
const fromSession = inject(replySessionKey, undefined)
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const options = computed(() =>
  roles.value
    .filter((r) => !r.archived)
    .map((r) => ({
      value: r.id,
      label: r.name,
      hint: r.summary,
      tag: groupOf(r, props.item.id) ? '已添加' : undefined,
      avatar: avatarOf(r),
    })),
)
const stored = computed(() => !!byId(props.item.id))
const selected = ref(
  options.value.find((o) => o.value === props.preferred)?.value ||
    options.value.find((o) => !o.tag)?.value ||
    options.value[0]?.value,
)
const role = computed(() => roles.value.find((r) => r.id === selected.value && !r.archived))
const group = ref(role.value?.groups[0]?.id || '')
const groups = computed(
  () =>
    role.value?.groups.map((g) => ({
      value: g.id,
      label: g.name,
      hint: g.mode === 'always' ? '始终使用' : '按需读取',
    })) || [],
)
const existing = computed(() => role.value && groupOf(role.value, props.item.id))
const error = ref(''),
  busy = ref(false)
function choose(id: string) {
  selected.value = id
  group.value = role.value?.groups[0]?.id || ''
  error.value = ''
}
async function storeReply() {
  if (!props.reply || stored.value) return
  const item = props.item
  if (!item.name.trim() || !item.text.trim()) throw Error('请填写资料名称和正文')
  item.params = completeParameters(item)
  expandResources([item.id], item)
  await writeStore('SaveResource', item)
}
async function add() {
  if (!role.value || existing.value || busy.value) return
  const copy = cloneRole(role.value)
  const target = copy.groups.find((g) => g.id === group.value)
  if (!target) {
    error.value = '此分组已变更，请重新选择'
    return
  }
  target.members.push(props.item.id)
  busy.value = true
  try {
    await storeReply()
    await writeStore('SaveRole', copy)
    toast('已添加到 ' + copy.name + ' / ' + target.name)
    emit('close')
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
async function create() {
  busy.value = true
  try {
    await storeReply()
    emit('close')
    openRole({ added: props.item.id, create: true }, fromSession)
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="lib-dialog scroll"
    aria-label="添加到角色"
    @cancel.prevent="!busy && emit('close')"
  >
    <div class="row">
      <h2>添加到角色</h2>
      <button class="icon ml" title="关闭" :disabled="busy" @click="emit('close')"><X /></button>
    </div>
    <div class="lib-form" :inert="busy">
      <template v-if="reply && !stored">
        <label>资料名称<input v-model="item.name" autofocus /></label>
        <label>正文<textarea v-model="item.text" rows="5" /></label>
      </template>
      <strong v-else class="truncate">{{ item.name }}</strong>
      <span v-if="reply && stored" role="status">资料已保存到资源库，重试只会添加到角色。</span>
      <template v-if="options.length">
        <div class="lib-label">
          角色
          <ChoiceMenu
            kind="field"
            label="选择角色"
            :value="selected"
            :options="options"
            search-placeholder="搜索角色"
            @change="choose"
          >
            <RoleAvatar v-if="role" :avatar="avatarOf(role)" /><span class="truncate">{{
              role?.name || '选择角色'
            }}</span
            ><ChevronDown class="ml" :size="15" />
            <template #leading="{ option }"
              ><RoleAvatar :avatar="options.find((o) => o.value === option.value)!.avatar"
            /></template>
          </ChoiceMenu>
        </div>
        <span v-if="existing">已在「{{ existing.name }}」中</span>
        <div v-else-if="groups.length" class="lib-label">
          分组
          <ChoiceMenu
            kind="field"
            label="目标分组"
            :value="group"
            :options="groups"
            @change="group = $event"
          />
        </div>
        <span v-else class="lib-error">此角色暂无可用分组</span>
      </template>
      <span v-else class="lib-muted">暂无可用角色</span>
      <span v-if="error" class="lib-error" role="alert">{{ error }}</span>
    </div>
    <div class="row footbar">
      <button class="plain" :disabled="busy" @click="create"><Plus :size="15" />新建角色</button>
      <button class="plain ml" :disabled="busy" @click="emit('close')">取消</button>
      <button
        class="primary"
        v-if="options.length"
        :disabled="busy || !!existing || !role || !group"
        @click="add"
      >
        {{ reply && !stored ? '保存并添加' : '添加' }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
dialog {
  width: min(480px, 94vw);
  max-height: 90vh;
  overflow-wrap: anywhere;
}
.footbar {
  margin-top: 22px;
  flex-wrap: wrap;
}
</style>
