<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Check, Folder, FolderPlus, Layers3, Search, Trash2, X } from 'lucide-vue-next'
import { chooseFolder, color, message, nameOf, projects } from './board'
import {
  normalize,
  owners,
  projectGroups,
  removeGroup,
  saveGroup,
  swatches,
  type ProjectGroup,
} from './groups'

const modal = ref<HTMLDialogElement>(),
  input = ref<HTMLInputElement>()
const editing = ref(''),
  name = ref(''),
  tint = ref<string>(swatches[0][1])
const paths = ref<string[]>([]),
  query = ref(''),
  error = ref(''),
  deleting = ref(false)
const picked = computed(() => new Set(paths.value.map(normalize)))
const moved = computed(
  () =>
    paths.value.filter((path) => {
      const owner = owners.value.get(normalize(path))
      return owner && owner.id !== editing.value
    }).length,
)
const duplicate = computed(
  () =>
    name.value.trim() === '未分组' ||
    projectGroups.value.some(
      (g) => g.id !== editing.value && g.name.toLowerCase() === name.value.trim().toLowerCase(),
    ),
)
const matches = computed(() => {
  const term = query.value.trim().toLowerCase()
  return projects.value.filter((p) => (nameOf(p) + ' ' + p).toLowerCase().includes(term))
})
function open(group?: ProjectGroup, first?: string, remove = false) {
  editing.value = group?.id || ''
  name.value = group?.name || ''
  tint.value = group?.color || swatches[projectGroups.value.length % swatches.length][1]
  paths.value = group ? [...group.paths] : first ? [first] : []
  deleting.value = remove
  error.value = query.value = ''
  modal.value?.showModal()
  nextTick(() => input.value?.focus())
}
function toggle(path: string) {
  if (picked.value.has(normalize(path)))
    paths.value = paths.value.filter((p) => normalize(p) !== normalize(path))
  else paths.value.push(path)
}
async function addFolder() {
  const path = await chooseFolder()
  if (path) {
    query.value = ''
    if (!picked.value.has(normalize(path))) paths.value.push(path)
  }
}
async function submit() {
  if (!name.value.trim() || duplicate.value) return
  try {
    if (deleting.value) await removeGroup(editing.value)
    else
      await saveGroup({
        id: editing.value || crypto.randomUUID(),
        name: name.value.trim(),
        color: tint.value,
        paths: paths.value,
      })
    modal.value?.close()
  } catch (e) {
    error.value = message(e)
  }
}
defineExpose({ open })
</script>
<template>
  <dialog ref="modal" class="group-editor" @click.self="modal?.close()" aria-labelledby="group-editor-title">
    <div class="modal">
      <div class="row modal-title">
        <Layers3 :size="20" :style="{ color: tint }" />
        <h3 id="group-editor-title">{{ deleting ? '删除分组' : editing ? '编辑分组' : '新建项目分组' }}</h3>
        <button class="icon ml" title="关闭" @click="modal?.close()"><X /></button>
      </div>
      <p class="delete-message" v-if="deleting">
        删除“{{ name }}”后，组内的 {{ paths.length }} 个项目会回到“未分组”。项目文件和会话都会保留。
      </p>
      <template v-else>
        <label class="searchbar group-name">
          <span class="marker" :style="{ background: tint }" />
          <input
            ref="input"
            v-model="name"
            aria-label="分组名称"
            placeholder="分组名称，例如「工作项目」"
            maxlength="32"
            @keydown.enter="
              (e) => {
                if (!e.isComposing) submit()
              }
            "
          />
        </label>
        <div v-if="duplicate" class="error">该分组名称已存在，请换一个名称。</div>
        <div class="row palette" aria-label="分组颜色">
          <button
            v-for="[label, hex] in swatches"
            :key="hex"
            :style="{ '--tint': hex }"
            :title="label"
            :aria-pressed="hex === tint"
            @click="tint = hex"
          >
            <Check v-if="tint === hex" :size="14" :stroke-width="3" />
          </button>
        </div>
        <div class="row project-heading">
          选择项目 <span class="count">{{ paths.length }}</span>
          <button class="plain ml" @click="addFolder"><FolderPlus :size="15" />添加文件夹</button>
        </div>
        <label class="searchbar"
          ><Search :size="15" /><input v-model="query" placeholder="搜索项目或路径" /><button
            v-if="query"
            title="清空"
            @click="query = ''"
          >
            <X /></button
        ></label>
        <div class="members item-list scroll">
          <button
            v-for="p in matches"
            :key="p"
            class="member"
            :aria-pressed="picked.has(normalize(p))"
            :title="p"
            @click="toggle(p)"
          >
            <span class="checked"
              ><Check v-if="picked.has(normalize(p))" :size="13" :stroke-width="3"
            /></span>
            <Folder :size="16" :style="{ color: color(p) }" />
            <span class="truncate"
              >{{ nameOf(p) }}<small class="truncate">{{ p }}</small></span
            >
            <span
              v-if="owners.has(normalize(p)) && owners.get(normalize(p))?.id !== editing"
              class="tag truncate ml"
              >{{ owners.get(normalize(p))?.name }}</span
            >
          </button>
          <div v-if="!matches.length" class="no-rows">
            {{ query ? '没有匹配的项目' : '可以先建分组，稍后再添加项目' }}
          </div>
        </div>
        <p class="move-note" v-if="moved">{{ moved }} 个项目将从其他分组移入。</p>
      </template>
      <p class="error" v-if="error">{{ error }}</p>
      <div class="row group-actions">
        <button v-if="editing && !deleting" class="plain remove" @click="deleting = true">
          <Trash2 :size="14" />删除分组
        </button>
        <button class="secondary ml" @click="modal?.close()">取消</button>
        <button
          :class="deleting ? 'secondary remove' : 'primary'"
          :disabled="!name.trim() || duplicate"
          @click="submit"
        >
          {{ deleting ? '确认删除' : editing ? '保存更改' : '创建分组' }}
        </button>
      </div>
    </div>
  </dialog>
</template>
<style scoped>
.group-editor {
  width: min(460px, 90vw);
}
.marker {
  width: 10px;
  height: 10px;
  border-radius: var(--radius-mark);
}
.group-name {
  padding: 11px 13px;
  gap: 12px;
  font-size: 14px;
}
.palette {
  gap: 14px;
  margin: 16px 5px 18px;
}
.palette button {
  background: var(--tint);
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: #15201b;
  outline-offset: 3px;
}
.palette button[aria-pressed='true'],
.palette button:hover {
  outline: 1.5px solid var(--tint);
  filter: brightness(1.08);
}
.project-heading {
  font-size: 13px;
  color: var(--normal);
  border-top: 1px solid var(--border);
  padding: 12px 0 9px;
}
.project-heading button {
  font-size: 12px;
}
.members {
  max-height: clamp(90px, calc(100dvh - 415px), 280px);
  margin: 9px -4px 13px;
}
.member {
  width: 100%;
  gap: 11px;
  padding: 8px 10px;
  justify-content: start;
  text-align: left;
  font-size: 13px;
  color: var(--normal);
}
.member small {
  display: block;
  color: var(--dim);
  font-size: 11px;
  margin-top: 2px;
}
.member .tag {
  max-width: 28%;
  display: block;
}
.checked {
  width: 16px;
  height: 16px;
  flex: none;
  display: grid;
  place-items: center;
  border: 1px solid var(--dim);
  border-radius: var(--radius-chip);
}
.member[aria-pressed='true'] .checked {
  background: var(--accent);
  color: var(--ink);
  border-color: var(--accent);
}
.remove {
  color: var(--red);
}
.group-actions {
  padding-top: 16px;
  border-top: 1px solid var(--border);
}
.delete-message {
  overflow-wrap: anywhere;
  color: var(--normal);
  line-height: 1.8;
  margin: 10px 0 20px;
}
.move-note {
  margin-bottom: 12px;
  color: var(--amber);
  font-size: 12px;
}
</style>
