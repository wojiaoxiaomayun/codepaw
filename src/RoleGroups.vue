<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  FolderInput,
  FolderPlus,
  Library,
  Plus,
  Trash2,
  Undo2,
} from 'lucide-vue-next'
import { byId, folderPath } from './resources'
import {
  cloneRole,
  groupOf,
  modes,
  newRoleGroup,
  removeRoleItem,
  placeMembers,
  type Role,
  type RoleGroup,
  type RolePart,
} from './roles'
import ChoiceMenu from './ChoiceMenu.vue'
import InfoHint from './InfoHint.vue'
import { toast } from './board'

const props = defineProps<{ role: Role; target: string }>()
const emit = defineEmits<{
  pick: [id: string]
  open: [id: string]
  copy: [id: string]
  target: [id: string]
}>()
const list = ref<HTMLElement>()
const folded = ref(new Set<string>())
const creating = ref(false),
  newGroup = ref(''),
  input = ref<HTMLInputElement>()
const removal = ref<{ g: RoleGroup; id?: string; refs: number }>()
const confirm = ref<HTMLDialogElement>()
const undo = ref<Role>()
const drag = ref(''),
  over = ref('')
const count = computed(() => props.role.groups.reduce((n, g) => n + g.members.length, 0))
const ungrouped = computed(() => props.role.groups.find((g) => g.id === 'ungrouped')!)
function startGroup() {
  creating.value = true
  nextTick(() => input.value?.focus())
}
function cancelGroup() {
  creating.value = false
  newGroup.value = ''
}
function endDrag() {
  drag.value = ''
  over.value = ''
}
function create() {
  const name = newGroup.value.trim()
  if (!name) return
  const g = newRoleGroup(name)
  props.role.groups.splice(props.role.groups.indexOf(ungrouped.value), 0, g)
  creating.value = false
  newGroup.value = ''
  emit('target', g.id)
  locate({ groupId: g.id })
}
function locate(part: RolePart) {
  const id = part.resourceId
  const group = id ? groupOf(props.role, id)?.id : part.groupId
  if (!group) return
  folded.value.delete(group)
  nextTick(() => {
    const el = list.value?.querySelector<HTMLElement>(
      '[' + (id ? 'data-member' : 'data-group') + '="' + CSS.escape(id || group) + '"]',
    )
    el?.scrollIntoView({ block: 'nearest' })
    el?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  })
}
defineExpose({ locate })
function ask(g: RoleGroup, id?: string) {
  const refs = props.role.description.filter((p) => (id ? p.resourceId === id : p.groupId === g.id)).length
  removal.value = { g, id, refs }
  if (refs || (!id && g.members.length)) confirm.value?.showModal()
  else remove()
}
function remove(discard = false) {
  const { g, id } = removal.value!
  undo.value = cloneRole(props.role)
  const idx = id ? g.members.indexOf(id) : props.role.groups.indexOf(g)
  removeRoleItem(props.role, g, id, discard)
  if (id) {
    locate({ groupId: g.id, resourceId: g.members[idx] ?? g.members.at(-1) })
  } else {
    if (props.target === g.id) emit('target', 'ungrouped')
    locate({ groupId: ungrouped.value.id })
  }
  confirm.value?.close()
  removal.value = undefined
}
function restore() {
  if (!undo.value) return
  const { groups, description } = undo.value
  undo.value = undefined
  Object.assign(props.role, { groups, description })
}
// Never undo unrelated edits made after the removal.
watch(
  () => [props.role.groups, props.role.description],
  () => {
    if (undo.value && !removal.value) undo.value = undefined
  },
  { deep: true, flush: 'sync' },
)
function moveGroup(g: RoleGroup, to: number) {
  const groups = props.role.groups
  if (g === ungrouped.value || to < 0 || to >= groups.length - 1) return
  groups.splice(groups.indexOf(g), 1)
  groups.splice(to, 0, g)
  locate({ groupId: g.id })
}
function moveMember(id: string, to: RoleGroup, index = to.members.length) {
  const from = groupOf(props.role, id)
  if (index < 0 || (from === to && index >= to.members.length)) return
  placeMembers(props.role, [id], to, index)
  if (from && from.mode !== to.mode)
    toast('移入 ' + to.name + ' · ' + modes.find((m) => m.value === to.mode)?.label)
  locate({ resourceId: id })
}
function actions(g: RoleGroup, id: string) {
  const i = g.members.indexOf(id)
  const item = byId(id)
  return [
    { value: 'up', label: '上移', icon: ArrowUp, disabled: i === 0 },
    { value: 'down', label: '下移', icon: ArrowDown, disabled: i === g.members.length - 1 },
    { value: 'open', label: '查看原件', icon: Library },
    ...(item && !item.mcp && !item.skill ? [{ value: 'copy', label: '复制并仅替换此角色', icon: Copy }] : []),
    ...props.role.groups
      .filter((dest) => dest !== g)
      .map((dest) => ({
        value: 'move/' + dest.id,
        label: '移至 ' + dest.name,
        icon: FolderInput,
        hint: modes.find((m) => m.value === dest.mode)?.label,
      })),
    { value: 'remove', label: '从角色移除', icon: Trash2, caution: true },
  ]
}
function action(g: RoleGroup, id: string, value: string) {
  if (value === 'remove') ask(g, id)
  else if (value === 'copy') emit('copy', id)
  else if (value === 'open') emit('open', id)
  else if (value.startsWith('move/'))
    moveMember(
      id,
      props.role.groups.find((dest) => dest.id === value.slice(5))!,
    )
  else moveMember(id, g, g.members.indexOf(id) + (value === 'up' ? -1 : 1))
}
function startDrag(e: DragEvent, value: string) {
  drag.value = value
  e.dataTransfer?.setData('application/codepaw-role', value)
}
function drop(e: DragEvent, g: RoleGroup, index?: number) {
  over.value = ''
  const token = e.dataTransfer?.getData('application/codepaw-role')
  if (token?.startsWith('group/')) {
    const source = props.role.groups.find((v) => v.id === token.slice(6))
    if (source) moveGroup(source, Math.min(props.role.groups.indexOf(g), props.role.groups.length - 2))
  } else if (token?.startsWith('member/')) {
    const id = token.slice(7)
    const r = byId(id)
    if (!r || r.builtin || r.kind === '分组') return
    if (!drag.value && groupOf(props.role, id)) locate({ resourceId: id })
    else moveMember(id, g, index ?? g.members.length - Number(g.members.includes(id)))
  }
}
</script>
<template>
  <div ref="list" class="role-groups" @dragend="endDrag">
    <div class="row groups-title">
      <strong>角色资源</strong><span class="count">{{ count }}</span>
      <InfoHint
        label="角色资源"
        text="分组和顺序只影响当前角色。始终使用的资料会在技能中标为工作前必读，其他资料按需查阅。可拖动或用 Alt + ↑ / ↓ 调整顺序。"
      />
      <button class="plain ml" @click="startGroup"><FolderPlus :size="16" />新建分组</button>
    </div>
    <div v-if="creating" class="row lib-form new-group" @keydown.esc="cancelGroup">
      <input
        ref="input"
        v-model="newGroup"
        aria-label="新分组名称"
        placeholder="分组名称"
        @keydown.enter.prevent="!$event.isComposing && create()"
      />
      <button class="plain" @click="cancelGroup">取消</button>
      <button class="secondary" :disabled="!newGroup.trim()" @click="create">添加</button>
    </div>
    <section
      v-for="(g, i) in role.groups"
      :key="g.id"
      class="role-group"
      :data-group="g.id"
      :class="{ over: over === g.id }"
      @dragover.prevent="over = g.id"
      @dragleave="over = ''"
      @drop.prevent="drop($event, g)"
    >
      <div
        class="row group-head"
        :draggable="g.id !== 'ungrouped'"
        @dragstart="startDrag($event, 'group/' + g.id)"
        @keydown.alt.up.prevent="moveGroup(g, i - 1)"
        @keydown.alt.down.prevent="moveGroup(g, i + 1)"
      >
        <button
          class="icon"
          :title="(folded.has(g.id) ? '展开 ' : '收起 ') + g.name"
          :aria-expanded="!folded.has(g.id)"
          @click="folded.has(g.id) ? folded.delete(g.id) : folded.add(g.id)"
        >
          <ChevronRight v-if="folded.has(g.id)" /><ChevronDown v-else />
        </button>
        <span v-if="g.id === 'ungrouped'" class="group-name">{{ g.name }}</span>
        <input
          v-else
          class="group-name"
          v-model="g.name"
          aria-label="分组名称"
          :title="g.name"
          placeholder="分组名称"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <span class="count">{{ g.members.length }}</span>
        <div class="row group-controls ml">
          <ChoiceMenu
            kind="field"
            trigger-class="plain"
            :label="g.name + ' 使用方式'"
            :value="g.mode"
            :options="modes"
            @change="g.mode = $event === 'demand' ? 'demand' : 'always'"
          />
          <button class="icon" :title="'添加到 ' + g.name" @click="emit('pick', g.id)"><Plus /></button>
          <ChoiceMenu
            v-if="g.id !== 'ungrouped'"
            kind="field"
            trigger-class="icon"
            :label="g.name + ' 分组操作'"
            value=""
            :options="[
              { value: 'up', label: '上移', icon: ArrowUp, disabled: i === 0 },
              { value: 'down', label: '下移', icon: ArrowDown, disabled: i === role.groups.length - 2 },
              { value: 'remove', label: '删除分组', icon: Trash2, caution: true },
            ]"
            @change="$event === 'remove' ? ask(g) : moveGroup(g, i + ($event === 'up' ? -1 : 1))"
            ><Ellipsis
          /></ChoiceMenu>
        </div>
      </div>
      <template v-if="!folded.has(g.id)">
        <div
          v-for="(id, j) in g.members"
          :key="id"
          class="row group-member"
          :data-member="id"
          draggable="true"
          :class="{ over: over === id }"
          @dragstart="startDrag($event, 'member/' + id)"
          @dragover.stop.prevent="over = id"
          @drop.stop.prevent="drop($event, g, j)"
          @keydown.alt.up.prevent="moveMember(id, g, j - 1)"
          @keydown.alt.down.prevent="moveMember(id, g, j + 1)"
        >
          <button class="plain lib-grow" :title="'查看原件 · ' + byId(id)?.name" @click="emit('open', id)">
            <span class="truncate">{{ byId(id)?.name || '资源已失效' }}</span>
            <small class="truncate">{{ folderPath(byId(id)?.parent || '') || byId(id)?.kind }}</small>
          </button>
          <ChoiceMenu
            kind="field"
            trigger-class="icon"
            :label="(byId(id)?.name || '资源') + ' 成员操作'"
            value=""
            :options="actions(g, id)"
            @change="action(g, id, $event)"
            ><Ellipsis
          /></ChoiceMenu>
        </div>
      </template>
    </section>
    <div class="row" v-if="undo">
      <span class="lib-muted">已从角色移除</span
      ><button class="plain" @click="restore"><Undo2 :size="15" />撤销</button>
    </div>
    <dialog ref="confirm" class="lib-dialog" aria-label="移除确认" @close="removal = undefined">
      <template v-if="removal">
        <h2>{{ removal.id ? '从角色移除' : '删除分组' }}</h2>
        <p v-if="removal.refs">正文中的 {{ removal.refs }} 处引用将转为普通文字。</p>
        <p v-if="!removal.id && removal.g.members.length">
          默认将 {{ removal.g.members.length }} 项移到未分组。若一起移除，相关正文标签也会转为普通文字。
        </p>
        <div class="row footbar">
          <button class="plain" @click="confirm?.close()">取消</button>
          <button
            v-if="!removal.id && removal.g.members.length"
            class="plain lib-danger"
            @click="remove(true)"
          >
            连同成员移除
          </button>
          <button class="secondary ml" @click="remove()">
            {{ removal.id ? '转为文字并移除' : '删除分组' }}
          </button>
        </div>
      </template>
    </dialog>
  </div>
</template>
<style scoped>
.role-groups,
.role-group {
  display: grid;
  min-width: 0;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr);
}
.role-group {
  border: 1px solid var(--border);
  border-radius: var(--radius-menu);
  padding: 6px;
  gap: 5px;
}
.role-group:focus-within {
  border-color: var(--edge);
}
.group-head,
.groups-title,
.footbar {
  flex-wrap: wrap;
  gap: 6px;
}
.group-name {
  min-width: 76px;
  flex: 1;
  font-weight: 550;
  padding: 4px;
}
.group-name:focus {
  outline: 1px solid var(--accent);
  border-radius: var(--radius-field);
}
.group-controls {
  gap: 6px;
}
.group-member {
  padding-left: 34px;
  min-width: 0;
}
.group-member button.lib-grow {
  justify-content: flex-start;
  gap: 10px;
  color: var(--normal);
}
.group-member small {
  max-width: 45%;
}
.group-member:focus-within {
  background: var(--selected);
  border-radius: var(--radius-button);
}
.new-group {
  display: flex;
}
.new-group input {
  flex: 1;
}
.over {
  outline: 2px solid var(--accent);
}
.group-member.over {
  outline: 0;
  box-shadow: 0 -2px var(--accent);
}
</style>
