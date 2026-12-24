<script setup lang="ts">
import { computed, ref } from 'vue'
import { call } from 'mygo-runtime'
import { CodeXml, Plus, Trash2 } from 'lucide-vue-next'
import { message } from './board'
import EditorIcon from './EditorIcon.vue'
import { editorLoadError, savedEditors, type ProjectEditor } from './editors'

const draft = defineModel<ProjectEditor[]>()
const editors = computed(() => draft.value ?? savedEditors.value)
const choosing = ref(false)
const error = ref('')

async function choose() {
  if (choosing.value) return
  choosing.value = true
  error.value = ''
  try {
    const selected = await call<ProjectEditor | null>('Board.ChooseEditor')
    if (!selected) return
    if (editors.value.some((e) => e.path.toLowerCase() === selected.path.toLowerCase())) {
      error.value = '此编辑器已添加'
      return
    }
    draft.value = [...editors.value, selected]
  } catch (e) {
    error.value = message(e)
  } finally {
    choosing.value = false
  }
}

function rename(editor: ProjectEditor, event: Event) {
  const name = (event.target as HTMLInputElement).value
  draft.value = editors.value.map((e) => (e.path === editor.path ? { ...e, name } : e))
}
function remove(editor: ProjectEditor) {
  error.value = ''
  draft.value = editors.value.filter((e) => e.path !== editor.path)
}
</script>

<template>
  <div class="row editor-tools">
    <span>会话和项目菜单</span>
    <button class="secondary ml" :disabled="choosing" @click="choose"><Plus :size="15" />添加编辑器</button>
  </div>
  <p v-if="error || editorLoadError" role="alert" class="red">{{ error || editorLoadError }}</p>
  <div v-if="!editors.length" class="empty">
    <CodeXml :size="25" />
    暂未添加编辑器
  </div>
  <div v-for="editor in editors" :key="editor.path" class="row editor-item">
    <EditorIcon :icon="editor.icon" :size="20" />
    <div class="editor-info">
      <input
        :value="editor.name"
        aria-label="编辑器名称"
        placeholder="编辑器名称"
        maxlength="80"
        @input="rename(editor, $event)"
      />
      <div class="truncate" :title="editor.path">{{ editor.path }}</div>
    </div>
    <button class="icon" :title="'移除 ' + editor.name" @click="remove(editor)"><Trash2 /></button>
  </div>
</template>

<style scoped>
.editor-tools {
  border-top: 1px solid var(--border);
  font-size: 13px;
  padding: 12px 0;
}
.editor-tools button {
  padding: 6px 10px;
}
.red {
  font-size: 12.5px;
  margin-bottom: 8px;
}
.empty {
  display: grid;
  justify-items: center;
  gap: 9px;
  border-radius: var(--radius-item);
  padding: 28px 12px;
  text-align: center;
  background: var(--side);
  color: var(--muted);
  font-size: 13px;
}
.editor-item {
  gap: 12px;
  padding: 11px 4px;
  color: var(--muted);
  border-top: 1px solid var(--border);
}
.editor-info {
  min-width: 0;
  flex: 1;
  font-size: 12px;
  line-height: 1.8;
}
.editor-info input {
  border: 1px solid transparent;
  border-radius: var(--radius-chip);
  padding: 1px 6px;
  margin-left: -7px;
  width: 100%;
  font-size: 13px;
  font-weight: 500;
  color: var(--text);
}
.editor-info input:hover {
  background: var(--raised);
}
.editor-info input:focus {
  border-color: var(--accent);
}
.editor-item button:hover {
  color: var(--red);
}
</style>
