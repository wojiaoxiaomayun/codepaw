<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, ref } from 'vue'
import { call } from 'mygo-runtime'
import { File, FolderOpen, Plus, RefreshCw, Undo2, X } from 'lucide-vue-next'
import { message, openProjectFolder } from './board'
import ChoiceMenu from './ChoiceMenu.vue'
import type { Resource } from './resources'

const props = defineProps<{ item: Resource; editable?: boolean }>()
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
  const item = props.item
  const folder = destination.value
  emit('error', '')
  try {
    const result = await call<Record<string, string> | null>('Board.PickSkillFiles')
    if (!result || item !== props.item) return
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
</script>
<template>
  <section v-if="item.skill" class="skill-files">
    <div class="inline file-tools">
      <strong>附属文件</strong>
      <InfoHint
        label="附属文件"
        :text="
          editable ? '文件保留在技能目录中，使用时按需读取。' : '可在目录中编辑文件，修改后请重新载入并保存。'
        "
      />
      <span class="lib-muted">{{ files.filter((f) => !removed(f)).length }} 个</span>
      <template v-if="editable">
        <div class="ml">
          <ChoiceMenu
            kind="field"
            label="添加到"
            :options="folders"
            :value="destination"
            @change="destination = $event"
          />
        </div>
        <button type="button" class="plain lib-add" @click="add"><Plus :size="16" />添加文件</button>
      </template>
      <template v-else>
        <button type="button" class="plain ml" @click="openProjectFolder(item.skill.dir)">
          <FolderOpen :size="16" />打开目录
        </button>
        <button type="button" class="plain" title="读取磁盘上的技能，预览并保存修改" @click="emit('reload')">
          <RefreshCw :size="15" />重新载入
        </button>
      </template>
    </div>
    <div v-if="files.length" class="file-list scroll">
      <div v-for="file of files" :key="file" class="row skill-file">
        <File :size="15" />
        <span :class="['truncate', { removed: removed(file) }]" :title="file">{{ file }}</span>
        <small v-if="item.skillEdits?.add?.[file]" class="accent">待添加</small>
        <button
          v-if="editable"
          type="button"
          class="icon ml"
          :title="(removed(file) ? '恢复 ' : '移除 ') + file"
          @click="toggle(file)"
        >
          <Undo2 v-if="removed(file)" /><X v-else />
        </button>
      </div>
    </div>
    <span class="lib-muted" v-if="editable && files.length">请核对脚本及配置来源。</span>
  </section>
</template>
<style scoped>
.skill-files {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  font-size: 14px;
}
.skill-files strong {
  color: var(--text);
  font-weight: 540;
  font-size: 15px;
}
.file-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.file-tools button {
  font-size: 14px;
}
.file-tools :deep(.choice-trigger.field) {
  width: auto;
  padding: 7px 10px;
  gap: 10px;
}
.file-list {
  max-height: 180px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  border: 1px solid var(--border);
  border-radius: var(--radius-item);
  padding: 8px 12px;
  background: var(--side);
}
.skill-file {
  min-height: 28px;
  flex: none;
  gap: 8px;
  color: var(--normal);
}
.skill-file > svg {
  color: var(--muted);
}
.removed {
  text-decoration: line-through;
  color: var(--muted);
}
.skill-files .lib-muted {
  font-size: 13px;
  line-height: 1.6;
}
</style>
