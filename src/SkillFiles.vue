<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, ref, watch } from 'vue'
import { call } from 'mygo-runtime'
import { ChevronRight, File, Folder, FolderOpen, Plus, RefreshCw, Undo2, X } from 'lucide-vue-next'
import { message, openProjectFolder } from './board'
import ChoiceMenu from './ChoiceMenu.vue'
import type { Resource } from './resources'

const props = defineProps<{ item: Resource; saving: boolean }>()
const emit = defineEmits<{ reload: []; error: [text: string] }>()
const destination = ref('references')
const folders = [
  { value: 'references', label: '参考资料', hint: 'references/' },
  { value: 'scripts', label: '脚本', hint: 'scripts/' },
  { value: 'assets', label: '素材', hint: 'assets/' },
  { value: 'agents', label: '配置', hint: 'agents/' },
]
const files = computed(() => [
  ...(props.item.skill?.files || []),
  ...Object.keys(props.item.skillEdits?.add || {}),
])
const removed = (name: string) => props.item.skillEdits?.remove?.includes(name)
function toggle(name: string) {
  const edits = (props.item.skillEdits ??= {})
  if (edits.add?.[name]) delete edits.add[name]
  else if (removed(name)) edits.remove = edits.remove?.filter((f) => f !== name)
  else (edits.remove ??= []).push(name)
}
async function add() {
  const id = props.item.id
  const folder = destination.value
  emit('error', '')
  try {
    const result = await call<Record<string, string> | null>('Board.PickSkillFiles')
    const item = props.item
    if (!result || id !== item.id) return
    const additions: Record<string, string> = {}
    for (const [name, token] of Object.entries(result)) {
      const path = folder + '/' + name
      if (files.value.some((f) => f.toLowerCase() === path.toLowerCase()))
        throw Error('已存在同名文件 · ' + path)
      additions[path] = token
    }
    const edits = (item.skillEdits ??= {})
    edits.add = { ...edits.add, ...additions }
  } catch (e) {
    emit('error', message(e))
  }
}
const collapsed = ref(new Set<string>())
const selected = ref(''),
  body = ref(''),
  issue = ref('')
const entries = computed(() => {
  const seen = new Set<string>()
  const out: { path: string; name: string; group: boolean; depth: number }[] = []
  for (const file of [...files.value].sort()) {
    const parts = file.split('/')
    for (let i = 0; i < parts.length; i++) {
      const path = parts.slice(0, i + 1).join('/')
      const group = i < parts.length - 1
      if (!seen.has(path)) {
        out.push({ path, name: parts[i], group, depth: i })
        seen.add(path)
      }
      if (group && collapsed.value.has(path)) break
    }
  }
  return out
})
let version = 0
async function read(file: string) {
  const id = ++version
  selected.value = file
  issue.value = body.value = ''
  const r = props.item
  if (!r.revision || r.skillEdits?.import || r.skillEdits?.add?.[file]) {
    issue.value = '保存到资源库后可预览此文件'
    return
  }
  try {
    const text = await call<string>('Board.SkillFileText', r.id, r.skill!.hash, file)
    if (id === version) body.value = text || '（空文件）'
  } catch (e) {
    if (id === version) issue.value = message(e)
  }
}
watch(
  () => props.item.skill?.hash,
  () => {
    if (!selected.value) return
    if (!files.value.includes(selected.value)) selected.value = ''
    else void read(selected.value)
  },
)
</script>
<template>
  <section v-if="item.skill" class="skill-files">
    <div class="row file-tools">
      <strong>附属文件</strong>
      <InfoHint
        label="附属文件"
        text="文件保留在技能目录中，使用时按需读取。修改磁盘文件后，可重新载入并核对内容。"
      />
      <template v-if="item.revision">
        <button class="plain ml" :disabled="saving" @click="openProjectFolder(item.skill.dir)">
          <FolderOpen :size="16" />打开目录
        </button>
        <button class="plain" :disabled="saving" @click="emit('reload')">
          <RefreshCw :size="15" />重新载入
        </button>
      </template>
    </div>
    <div class="row file-tools">
      <ChoiceMenu
        kind="field"
        label="添加到"
        :options="folders"
        :value="destination"
        @change="destination = $event"
      />
      <button class="plain lib-add" :disabled="saving" @click="add"><Plus :size="16" />添加文件</button>
    </div>
    <div v-if="files.length" class="files-grid">
      <div class="file-list scroll">
        <div v-for="entry of entries" :key="entry.path" class="row skill-file">
          <button
            v-if="entry.group"
            class="plain file"
            :aria-expanded="!collapsed.has(entry.path)"
            :style="{ paddingLeft: 8 + entry.depth * 12 + 'px' }"
            @click="collapsed.has(entry.path) ? collapsed.delete(entry.path) : collapsed.add(entry.path)"
          >
            <ChevronRight :size="12" :class="{ open: !collapsed.has(entry.path) }" /><Folder
              :size="15"
            /><span class="truncate">{{ entry.name }}</span>
          </button>
          <template v-else>
            <button
              class="plain file"
              :class="{ picked: selected === entry.path, removed: removed(entry.path) }"
              :title="entry.path"
              :aria-label="entry.path"
              :style="{ paddingLeft: 8 + entry.depth * 12 + 'px' }"
              @click="read(entry.path)"
            >
              <File :size="15" /><span class="truncate">{{ entry.name }}</span>
            </button>
            <button
              class="icon"
              :disabled="saving"
              :title="(removed(entry.path) ? '恢复 ' : '移除 ') + entry.path"
              @click="toggle(entry.path)"
            >
              <Undo2 v-if="removed(entry.path)" /><X v-else />
            </button>
          </template>
        </div>
      </div>
      <div class="file-preview scroll">
        <p class="lib-muted">{{ selected || '尚未选择文件' }}</p>
        <pre v-if="selected">{{ issue || body }}</pre>
      </div>
    </div>
    <span v-else class="lib-muted">暂无附属文件</span>
  </section>
</template>
<style scoped>
.skill-files {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  font-size: 14px;
}
.file-tools {
  flex-wrap: wrap;
}
.file-tools :deep(.choice-trigger.field) {
  width: auto;
  gap: 12px;
  padding: 6px 10px;
}
.files-grid {
  display: grid;
  grid-template-columns: minmax(170px, 34%) minmax(0, 1fr);
  border: 1px solid var(--edge);
  border-radius: var(--radius-menu);
  overflow: hidden;
}
.file-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px;
  background: var(--side);
  max-height: 48vh;
}
.skill-file {
  gap: 4px;
  flex: none;
}
.file {
  font-size: 13px;
  flex: 1;
  min-width: 0;
  text-align: left;
  justify-content: start;
  gap: 6px;
  min-height: 31px;
  color: var(--normal);
}
.file .open {
  transform: rotate(90deg);
}
.file.removed {
  text-decoration: line-through;
  color: var(--muted);
}
.file-preview {
  padding: 12px 16px;
  min-height: 160px;
  max-height: 48vh;
  overflow-wrap: anywhere;
}
.file-preview p {
  margin: 0;
}
pre {
  white-space: pre-wrap;
  user-select: text;
  font-size: 13px;
  line-height: 1.65;
}
@container detail (max-width:600px) {
  .files-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .file-list {
    max-height: 220px;
  }
}
</style>
