<script setup lang="ts">
import { computed, ref } from 'vue'
import { call } from 'mygo-runtime'
import { ChevronDown, Download, Folder, Globe, MessageSquare, PackagePlus, Plus } from 'lucide-vue-next'
import { make, message, nameOf, openTask, previewSessions, sessionDefaults, toast } from './board'
import { attachResource } from './draft'
import type { Resource } from './resources'
import ChoiceMenu from './ChoiceMenu.vue'

const props = defineProps<{ item: Resource; beforeUse?: () => Promise<boolean> }>()
const targets = computed(() => [
  { value: 'new', label: '新建会话', icon: Plus },
  ...previewSessions.value.map((s) => ({
    value: s.key,
    label: s.title,
    hint: s.cwd ? nameOf(s.cwd) : '未选择项目',
    icon: MessageSquare,
  })),
])
async function attach(id: string) {
  if (props.beforeUse && !(await props.beforeUse())) return
  const s = id === 'new' ? make('', sessionDefaults.value) : previewSessions.value.find((s) => s.key === id)
  if (!s) return toast('会话已关闭，请重新选择')
  attachResource(s.draft, props.item)
  openTask(s)
}
const installs = [
  { value: 'project', label: '安装到项目', hint: '选择项目目录', icon: Folder },
  { value: 'global', label: '安装到全局', hint: '所有项目可用', icon: Globe },
]
const confirmGlobal = ref(false)
const busy = ref(false)
async function publish(mode: string) {
  if (busy.value) return
  if (props.beforeUse && !(await props.beforeUse())) return
  busy.value = true
  confirmGlobal.value = false
  try {
    const dest = await call<string>('Board.PublishSkill', props.item.id, props.item.revision, mode)
    if (dest) toast((mode === 'export' ? '已导出到 ' : '已安装到 ') + dest)
  } catch (e) {
    toast(message(e))
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="skill-tools">
    <ChoiceMenu
      kind="field"
      :trigger-class="item.builtin ? 'secondary' : 'primary'"
      label="引用到会话"
      caption="选择会话"
      value=""
      :options="targets"
      :search-placeholder="targets.length > 6 ? '搜索会话或项目' : undefined"
      @change="attach"
    >
      <MessageSquare :size="16" />引用到会话<ChevronDown :size="14" />
    </ChoiceMenu>
    <ChoiceMenu
      v-if="item.skill && !item.builtin"
      kind="field"
      trigger-class="plain"
      label="安装"
      caption="选择位置"
      value=""
      :options="installs"
      :disabled="busy"
      @change="$event === 'global' ? (confirmGlobal = true) : publish($event)"
    >
      <PackagePlus :size="16" />安装<ChevronDown :size="14" />
    </ChoiceMenu>
    <button v-if="item.skill && !item.builtin" class="plain" :disabled="busy" @click="publish('export')">
      <Download :size="16" />导出
    </button>
  </div>
  <div class="install-confirm" v-if="confirmGlobal">
    将独立副本安装到 Codex 主目录下的 skills 文件夹，所有项目都可使用。后续修改不会自动同步。
    <div class="row">
      <button class="plain ml" @click="confirmGlobal = false">取消</button>
      <button class="primary" @click="publish('global')">确认全局安装</button>
    </div>
  </div>
</template>
<style scoped>
.skill-tools,
.install-confirm .row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
.skill-tools :deep(button),
.install-confirm button {
  font-size: 14px;
  padding: 8px 12px;
}
.install-confirm {
  line-height: 1.7;
  font-size: 14px;
  padding: 16px;
  margin-top: 12px;
  background: var(--surface);
  border: 1px solid var(--edge);
  border-radius: var(--radius-menu);
}
</style>
