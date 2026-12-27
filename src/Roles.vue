<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ContactRound,
  Copy,
  Download,
  Eye,
  MessageSquarePlus,
  Ellipsis,
  FolderPlus,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-vue-next'
import { make, message, sessionDefaults, toast, view } from './board'
import { backToChat, choice, reviewRole, roleOrigin } from './roleTurns'
import { writeStore } from './store'
import {
  avatarOf,
  bots,
  blankRole,
  duplicateRole,
  groupOf,
  openLibrary,
  roles,
  roleTarget,
  useRoleDraft,
  type Role,
  type RolePart,
} from './roles'
import { byId } from './resources'
import ChoiceMenu from './ChoiceMenu.vue'
import RoleDescription from './RoleDescription.vue'
import RoleGroups from './RoleGroups.vue'
import RoleResources from './RoleResources.vue'
import RoleSkill from './RoleSkill.vue'
import RoleAvatar from './RoleAvatar.vue'

const { draft, saving, dirty, problem, conflict, current, load, flush } = useRoleDraft()
const page = ref<HTMLElement>(),
  name = ref<HTMLInputElement>(),
  summary = ref<HTMLInputElement>()
const groups = ref<InstanceType<typeof RoleGroups>>(),
  description = ref<InstanceType<typeof RoleDescription>>()
const picker = ref<InstanceType<typeof RoleResources>>()
const confirm = ref<HTMLDialogElement>()
const query = ref(''),
  archive = ref(false)
const target = ref('ungrouped')
const origin = ref('')
const width = ref(0)
const wide = computed(() => width.value >= 1040)
const narrow = computed(() => width.value < 740)
const hideList = ref(false),
  hidePicker = ref(false),
  showEditor = ref(false)
const batch = ref(false),
  mention = ref(false)
const showPicker = computed(() => batch.value || (wide.value && !hidePicker.value))
const showList = computed(() => (narrow.value ? !showEditor.value : !hideList.value))
const skill = ref<'library' | 'export'>()
const visible = computed(() =>
  roles.value.filter(
    (r) =>
      r.archived === archive.value &&
      [r.name, r.summary].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
const status = computed(() =>
  problem.value || conflict.value
    ? '保存失败'
    : saving.value
      ? '保存中'
      : !draft.value?.revision
        ? '草稿'
        : dirty.value
          ? '待保存'
          : '已保存',
)
const actions = computed(() => [
  { value: 'rename', label: '重命名', icon: Pencil },
  { value: 'copy', label: '复制角色', icon: Copy },
  {
    value: 'archive',
    label: archive.value ? '恢复角色' : '归档角色',
    icon: archive.value ? ArchiveRestore : Archive,
  },
  { value: 'delete', label: '删除角色', icon: Trash2, caution: true },
])
const observer = new ResizeObserver((entries) => {
  if (entries[0].contentRect.width) width.value = entries[0].contentRect.width
})
onMounted(() => observer.observe(page.value!))
onBeforeUnmount(() => observer.disconnect())
onDeactivated(() => {
  origin.value = ''
  void flush()
})

function select(r?: Role, copy = false) {
  load(r, copy)
  archive.value = !!r?.archived
  showEditor.value = !!r
  target.value = 'ungrouped'
  mention.value = false
  batch.value = false
  if (r && !r.revision) {
    query.value = ''
    nextTick(() => name.value?.select())
  }
}
async function switchTo(r: Role) {
  if (r.id === draft.value?.id) {
    showEditor.value = true
    return true
  }
  if (!(await flush())) {
    showEditor.value = true
    return false
  }
  select(roles.value.find((item) => item.id === r.id) ?? r)
  return true
}
async function backToList() {
  if (await flush()) showEditor.value = false
}
async function create() {
  if (!draft.value?.revision && draft.value) {
    showEditor.value = true
    name.value?.focus()
    return
  }
  if (await flush()) select(blankRole())
}
async function toggleArchive() {
  if (!(await flush())) return
  const next = !archive.value
  select()
  query.value = ''
  archive.value = next
}
function locate(part: RolePart) {
  showEditor.value = true
  nextTick(() => groups.value?.locate(part))
}
function duplicate() {
  if (!draft.value) return
  select(duplicateRole(draft.value), true)
  void flush()
}
async function action(r: Role, value: string) {
  if (!(await switchTo(r)) || !draft.value) return
  if (value === 'rename') return nextTick(() => name.value?.select())
  if (value === 'delete') return confirm.value?.showModal()
  if (!(await flush())) return
  if (value === 'copy') duplicate()
  else {
    draft.value.archived = !draft.value.archived
    if (await flush()) {
      const archived = draft.value.archived
      select()
      toast(archived ? '角色已归档' : '角色已恢复')
    }
  }
}
async function remove() {
  confirm.value?.close()
  const r = draft.value
  if (!r || saving.value) return
  try {
    if (r.revision) await writeStore('DeleteRole', r.id, r.revision)
    select()
  } catch (e) {
    problem.value = message(e)
  }
}
let trigger: HTMLElement | null
function pick(group: string, inline = false) {
  trigger = document.activeElement as HTMLElement
  target.value = group
  batch.value = true
  mention.value = inline
  nextTick(() => picker.value?.reset())
}
function closePicker() {
  if (!batch.value) hidePicker.value = true
  batch.value = false
  if (mention.value) description.value?.add()
  mention.value = false
  nextTick(() => trigger?.focus())
}
function add(ids: string[]) {
  if (!draft.value) select(blankRole())
  const r = draft.value!
  const dest = r.groups.find((g) => g.id === target.value) || r.groups.at(-1)!
  for (const id of ids) if (byId(id) && !groupOf(r, id)) dest.members.push(id)
  const inline = mention.value
  batch.value = false
  mention.value = false
  if (inline) nextTick(() => description.value?.add(ids[0]))
  else if (r.name) locate({ resourceId: ids[0] })
}
function existing(id: string) {
  if (mention.value) add([id])
  else {
    batch.value = false
    locate({ resourceId: id })
  }
}
async function library(id?: string, create = false, copy = false) {
  if ((!draft.value?.name.trim() && !draft.value?.revision) || (await flush())) openLibrary(id, create, copy)
}
async function generate(mode: 'export' | 'library') {
  if (!draft.value?.name.trim()) {
    name.value?.focus()
    problem.value = '请填写角色名称'
    return
  }
  if (await flush()) skill.value = mode
}
async function useRole(action: 'create' | 'apply' | 'preview') {
  const r = draft.value
  if (!r || !(await flush())) return
  if (!r.description.some((p) => p.resourceId || p.groupId || p.text?.trim())) {
    toast('请先填写角色描述')
    description.value?.focus()
    return
  }
  if (action === 'preview') return reviewRole(r)
  if (action === 'apply') return backToChat(r)
  roleOrigin.value = undefined
  const session = make('', sessionDefaults.value)
  session.role = choice(r)
  await nextTick()
  document.getElementById(session.key)?.querySelector<HTMLElement>('.folder-control')?.focus()
}
watch(view, (next) => {
  if (next !== 'roles' && next !== 'resources') roleOrigin.value = undefined
})
onActivated(async () => {
  const request = roleTarget.value
  roleTarget.value = undefined
  if (request?.create) {
    if (!(await flush())) return
    select(blankRole())
  }
  if (request?.added && request.replace) {
    const { added, replace } = request
    const g = draft.value && groupOf(draft.value, replace)
    if (g && draft.value) {
      g.members.splice(g.members.indexOf(replace), 1, added)
      draft.value.description = draft.value.description.map((p) =>
        p.resourceId === replace ? { resourceId: added } : p,
      )
      locate({ resourceId: added })
    } else toast('已保留资源副本，原成员已变更，请重新选择')
  } else if (request?.added) add([request.added])
  if (request?.id) {
    const r = roles.value.find((r) => r.id === request.id)
    if (r && (await switchTo(r)) && request.member) {
      origin.value = request.member
      locate({ resourceId: request.member })
    }
  } else if (!draft.value && visible.value.length && page.value!.clientWidth >= 740) select(visible.value[0])
})
watch(
  () => draft.value?.id,
  () => {
    if (!draft.value) {
      showEditor.value = false
      skill.value = undefined
    }
  },
)
</script>
<template>
  <section ref="page" class="library-page roles-page" :class="{ wide, narrow }">
    <div class="row page-head" :inert="!wide && batch">
      <button v-if="narrow && showEditor" class="icon" title="返回角色列表" @click="backToList">
        <ArrowLeft />
      </button>
      <button
        v-else-if="!narrow"
        class="icon"
        title="切换角色列表"
        :aria-expanded="showList"
        @click="hideList = !hideList"
      >
        <PanelLeft />
      </button>
      <h1>角色</h1>
      <button v-if="roleOrigin" class="plain" @click="flush().then((ok) => ok && backToChat())">
        <ArrowLeft :size="15" />返回会话
      </button>
      <button v-if="origin" class="plain" @click="library(origin)">
        <ArrowLeft :size="15" />返回资源详情
      </button>
      <template v-if="draft && (!narrow || showEditor)">
        <span class="lib-muted ml" role="status">{{ status }}</span>
        <button v-if="!draft.revision" class="plain" :disabled="saving" @click="confirm?.showModal()">
          放弃草稿
        </button>
        <button class="plain" @click="pick(target)"><FolderPlus :size="15" />添加资源</button>
      </template>
      <button
        v-if="wide"
        :class="['icon', { ml: !draft }]"
        title="切换资源库"
        :aria-expanded="showPicker"
        @click="batch ? closePicker() : (hidePicker = !hidePicker)"
      >
        <PanelRight />
      </button>
    </div>
    <div class="role-body">
      <section v-show="showList" class="role-list" :inert="!wide && batch">
        <label class="searchbar">
          <Search /><input v-model="query" aria-label="搜索角色" placeholder="搜索角色" />
          <button v-if="query" class="icon" title="清空角色搜索" @click.prevent="query = ''"><X /></button>
        </label>
        <div class="row list-title">
          <strong>{{ archive ? '已归档' : '我的角色' }}</strong>
          <button class="icon ml" title="新建角色" @click="create"><Plus /></button>
        </div>
        <div class="item-list scroll">
          <div
            v-for="r in visible"
            :key="r.id"
            class="row role-row"
            :class="{ picked: r.id === draft?.id }"
            @contextmenu.prevent="
              ($event.currentTarget as HTMLElement).querySelector<HTMLButtonElement>('.icon')?.click()
            "
          >
            <button
              class="lib-grow"
              :title="r.name + ' · ' + r.summary"
              :aria-pressed="r.id === draft?.id"
              @click="switchTo(r)"
            >
              <RoleAvatar :avatar="avatarOf(r)" :size="30" /><span class="truncate">{{ r.name }}</span>
            </button>
            <ChoiceMenu
              kind="field"
              trigger-class="icon"
              :label="r.name + ' 角色操作'"
              value=""
              :options="actions"
              @change="action(r, $event)"
              ><Ellipsis
            /></ChoiceMenu>
          </div>
          <div v-if="!visible.length" class="lib-muted">
            {{ query ? '没有匹配的角色' : archive ? '暂无归档角色' : '暂无角色' }}
          </div>
        </div>
        <button class="plain archive" @click="toggleArchive">
          <Archive :size="15" />{{ archive ? '我的角色' : '已归档' }}
        </button>
      </section>
      <div v-show="!narrow || showEditor" class="role-work" :inert="!wide && batch">
        <template v-if="draft">
          <div v-if="problem || conflict" class="row error" role="alert">
            <span>{{
              conflict ? (current ? '另一窗口已更新 ' + current.name : '另一窗口已删除此角色') : problem
            }}</span>
            <button v-if="conflict" class="plain" @click="select(current)">
              {{ current ? '载入新版' : '放弃草稿' }}
            </button>
            <button v-else class="plain" @click="flush">重试</button>
            <button class="plain" @click="duplicate">另存副本</button>
          </div>
          <div class="role-editor scroll" :key="draft.id">
            <div class="row identity">
              <ChoiceMenu
                kind="field"
                trigger-class="avatar"
                label="选择头像"
                :value="avatarOf(draft)"
                :options="bots"
                @change="draft.avatar = $event"
              >
                <RoleAvatar :avatar="avatarOf(draft)" :size="54" />
                <template #leading="{ option }"><RoleAvatar :avatar="option.value" :size="32" /></template>
              </ChoiceMenu>
              <div class="lib-grow">
                <input
                  class="name"
                  ref="name"
                  aria-label="角色名称"
                  placeholder="角色名称"
                  v-model="draft.name"
                  @keydown.enter="!$event.isComposing && summary?.focus()"
                />
                <input
                  ref="summary"
                  aria-label="角色简介"
                  placeholder="一句话简介"
                  v-model="draft.summary"
                  @keydown.tab.exact.prevent="description?.focus()"
                />
              </div>
            </div>
            <RoleDescription ref="description" :role="draft" @locate="locate" @pick="pick(target, true)" />
            <RoleGroups
              ref="groups"
              :role="draft"
              :target="target"
              @pick="pick"
              @open="library"
              @copy="library($event, false, true)"
              @target="target = $event"
            />
          </div>
          <div class="row role-foot">
            <span class="lib-muted" v-if="draft.archived">已归档</span>
            <button class="plain" @click="useRole('preview')"><Eye :size="16" />预览</button>
            <button class="plain ml" @click="generate('export')"><Download :size="16" />导出文件夹</button>
            <button class="secondary" @click="generate('library')"><Sparkles :size="16" />生成 Skill</button>
            <button v-if="roleOrigin && !draft.archived" class="secondary" @click="useRole('apply')">
              应用到当前会话
            </button>
            <button v-if="!draft.archived" class="primary" @click="useRole('create')">
              <MessageSquarePlus :size="16" />创建会话
            </button>
          </div>
        </template>
        <div v-else class="lib-empty">
          <ContactRound :size="44" />
          <h3>{{ archive ? '已归档' : '我的角色' }}</h3>
          <button class="primary" @click="create"><Plus :size="16" />新建角色</button>
          <button v-if="!archive" class="plain" @click="library(undefined, true)">新建资料</button>
        </div>
      </div>
      <div v-if="batch && !wide" class="picker-shade" @click="closePicker" />
      <RoleResources
        v-show="showPicker"
        ref="picker"
        :role="draft"
        :target="target"
        :batch="batch"
        :mention="mention"
        @target="target = $event"
        @add="add"
        @locate="existing"
        @close="closePicker"
        @library="library(undefined, $event)"
      />
    </div>
    <dialog ref="confirm" class="lib-dialog" aria-label="确认删除角色">
      <h2>{{ draft?.revision ? '删除角色' : '放弃草稿' }}</h2>
      <p>将移除「{{ draft?.name || '未命名角色' }}」及其分组。资源库原件与已生成的技能会保留。</p>
      <div class="row footbar">
        <button class="plain ml" @click="confirm?.close()">取消</button>
        <button class="secondary lib-danger" @click="remove">确认移除</button>
      </div>
    </dialog>
    <RoleSkill v-if="skill && draft" :role="draft" :target="skill" @close="skill = undefined" />
  </section>
</template>
<style scoped>
.roles-page {
  font-size: 14px;
  position: relative;
}
.roles-page .page-head {
  flex-wrap: wrap;
  padding: 16px 20px;
  gap: 8px;
  border-bottom: 1px solid var(--border);
}
.role-body,
.role-list,
.role-work {
  display: flex;
  min-height: 0;
  min-width: 0;
}
.role-body {
  flex: 1;
}
.role-list,
.role-work {
  flex-direction: column;
}
.role-list {
  width: clamp(184px, 18cqw, 220px);
  padding: 16px 10px 10px;
  border-right: 1px solid var(--border);
  background: var(--surface);
  gap: 12px;
}
.role-list .searchbar {
  flex: none;
  max-width: none;
}
.list-title {
  padding-left: 8px;
  color: var(--normal);
}
.role-list .item-list {
  flex: 1;
  gap: 6px;
}
.role-list .lib-muted {
  padding: 6px 8px;
}
.role-row {
  padding: 2px;
  gap: 5px;
  border-radius: var(--radius-menu);
}
.role-row:hover {
  background: var(--hover);
}
.role-row.picked {
  background: var(--selected);
}
.role-row button.lib-grow {
  justify-content: flex-start;
  padding: 5px;
  min-height: 36px;
}
.role-row button.lib-grow:hover {
  background: transparent;
}
.role-row:not(:focus-within, :hover, .picked) :deep(.icon:not([aria-expanded='true'])) {
  opacity: 0;
}
.role-list .archive {
  justify-content: flex-start;
  padding: 9px;
}
.role-work {
  flex: 1;
}
.role-work .lib-empty {
  flex: 1;
}
.role-editor {
  display: flex;
  flex-direction: column;
  padding: 24px clamp(14px, 2.2cqw, 38px) 38px;
  gap: 24px;
  flex: 1;
  scroll-padding: 18px;
}
.role-editor > * {
  flex: none;
}
.identity {
  gap: 14px;
}
.identity :deep(.avatar) {
  padding: 0;
  overflow: hidden;
  flex: none;
  width: 54px;
  height: 54px;
  font-size: 25px;
  border-radius: var(--radius-card);
  background: var(--selected);
}
.identity input {
  width: 100%;
  padding: 5px 7px;
  border: 1px solid transparent;
  border-radius: var(--radius-field);
  color: var(--normal);
}
.identity input.name {
  font-weight: 620;
  font-size: var(--type-page);
  line-height: 1.3;
  color: var(--text);
}
.identity input:hover {
  background: var(--hover);
}
.identity input:focus {
  border-color: var(--accent);
  background: var(--side);
}
.role-foot,
.error {
  gap: 8px;
  flex-wrap: wrap;
  border-top: 1px solid var(--border);
  padding: 14px 20px;
}
.error {
  color: var(--red);
  max-height: 30%;
  overflow: auto;
  overflow-wrap: anywhere;
}
.role-picker {
  width: clamp(280px, 26cqw, 320px);
}
.picker-shade {
  position: absolute;
  inset: 0;
  background: #08071755;
  z-index: 1;
}
.roles-page:not(.wide) .role-picker {
  position: absolute;
  inset: 0 0 0 auto;
  width: min(360px, 100%);
  z-index: 2;
}
.narrow .role-list,
.roles-page.narrow .role-picker {
  width: 100%;
  border: none;
}
.narrow .page-head,
.narrow .role-foot {
  padding: 10px;
}
@media (max-height: 600px) {
  .roles-page .page-head,
  .role-foot {
    padding-block: 8px;
  }
  .role-editor {
    padding-block: 14px;
    gap: 14px;
  }
}
</style>
