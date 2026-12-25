<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { ref } from 'vue'
import {
  CheckSquare,
  Library,
  MessagesSquare,
  Folder,
  SquareTerminal,
  CalendarClock,
  Settings2,
  Copy,
  ShieldCheck,
  ArrowUpRight,
  Power,
  RotateCcw,
} from 'lucide-vue-next'
import { appModules, appSkillId, appMcpId, appEnabled, appConfirmation } from './codepaw'
import type { Resource } from './resources'
import { writeStore } from './store'
import { toast, message } from './board'
import SkillActions from './SkillActions.vue'
defineProps<{ item: Resource }>()
defineEmits<{ copy: []; open: [id: string] }>()
const icons = {
  tasks: CalendarClock,
  todos: CheckSquare,
  resources: Library,
  projects: Folder,
  commands: SquareTerminal,
  conversations: MessagesSquare,
  settings: Settings2,
}
const tools = ['查看授权模块', '列出可用操作', '查看参数和授权要求', '执行单项操作']
const pending = ref(false)
async function saveOption(
  method: 'SetCodePawSkill' | 'SetCodePawConfirmation' | 'ResetCodePawSkill',
  enabled?: boolean,
) {
  pending.value = true
  try {
    await writeStore(method, ...(enabled === undefined ? [] : [enabled]))
  } catch (e) {
    toast(message(e))
  } finally {
    pending.value = false
  }
}
async function changeConfirmation(event: Event) {
  const input = event.target as HTMLInputElement
  await saveOption('SetCodePawConfirmation', input.checked)
  input.checked = appConfirmation.value
}
</script>
<template>
  <article class="builtin">
    <div class="line">
      <span class="mark"><ShieldCheck :size="17" />内置 · {{ item.kind }}</span>
      <button class="plain" :disabled="pending" @click="saveOption('SetCodePawSkill', !appEnabled)">
        <Power :size="15" />{{ appEnabled ? '停用' : '启用' }}
      </button>
    </div>
    <header>
      <div class="hint-title">
        <h1>{{ item.skill ? '$codepaw' : 'CodePaw' }}</h1>
        <InfoHint
          v-if="appEnabled"
          label="CodePaw"
          :text="
            item.skill
              ? '在聊天框输入 $ 并选中 codepaw，发送后在当前会话持续启用。可在输入框的 MCP 菜单关闭，任务需单独授权。'
              : '随内置技能在当前会话启用，可在输入框的 MCP 菜单关闭。仅在本机监听，不写入全局 MCP 配置。'
          "
        />
      </div>
      <p v-if="!appEnabled">
        已停用。依赖此技能的任务将无法执行。恢复默认会重新启用技能、本机服务和二次确认。
      </p>
      <SkillActions v-if="item.skill && appEnabled" :item="item" />
    </header>
    <label v-if="item.skill" class="confirmation">
      <strong>操作二次确认</strong>
      <input
        class="ui-switch"
        type="checkbox"
        role="switch"
        aria-label="操作二次确认"
        aria-describedby="skill-confirmation-hint"
        :checked="appConfirmation"
        :disabled="pending"
        @change="changeConfirmation"
      />
      <span id="skill-confirmation-hint" :class="{ unconfirmed: !appConfirmation }">
        {{
          appConfirmation
            ? '修改或删除数据、保存或启停快捷指令、读取正文、运行任务等操作前，会先请你确认。'
            : '已关闭。此技能可直接修改或删除数据、启停指令、读取正文、运行任务和调整设置。新任务继承完全访问权限、任务内置授权、全部会话授权、指定工作目录及指令自身的执行前确认仍须单独确认。'
        }}
      </span>
    </label>
    <section>
      <h2>{{ item.skill ? '可用范围' : '工具列表' }}</h2>
      <div class="capabilities">
        <template v-if="item.skill">
          <div class="pairing" v-for="([title, description], key) in appModules" :key="key">
            <strong><component :is="icons[key]" :size="16" />{{ title }}</strong
            ><span>{{ description }}</span>
          </div>
        </template>
        <div v-else class="pairing" v-for="(name, i) in item.mcp?.tools" :key="name">
          <code>{{ name }}</code><span>{{ tools[i] }}</span>
        </div>
      </div>
      <p>任务只能按授权查询或新增待办。</p>
    </section>
    <details v-if="item.skill">
      <summary>查看技能指令</summary>
      <p>{{ item.text }}</p>
    </details>
    <footer>
      <button class="secondary" @click="$emit('open', item.skill ? appMcpId : appSkillId)">
        {{ item.skill ? '关联的 MCP' : '关联的技能' }}<ArrowUpRight :size="16" />
      </button>
      <button v-if="item.skill" class="plain" @click="$emit('copy')">
        <Copy :size="15" />复制为普通技能
      </button>
      <button
        v-if="!appEnabled || (item.skill && !appConfirmation)"
        class="plain"
        :disabled="pending"
        @click="saveOption('ResetCodePawSkill')"
      >
        <RotateCcw :size="15" />恢复默认
      </button>
    </footer>
  </article>
</template>
<style scoped>
.builtin {
  display: grid;
  gap: 24px;
  font-size: 14px;
  line-height: 1.65;
  grid-template-columns: minmax(0, 1fr);
  max-width: 800px;
}
.line,
footer,
.mark,
strong {
  display: flex;
  align-items: center;
  gap: 8px;
}
.line,
footer {
  flex-wrap: wrap;
}
.line {
  justify-content: space-between;
}
.confirmation {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px 16px;
  padding: 16px;
  border-radius: var(--radius-popover);
  background: var(--surface);
  border: 1px solid var(--edge);
  cursor: pointer;
}
.confirmation:hover {
  border-color: var(--accent);
}
.confirmation span {
  grid-column: 1 / -1;
  color: var(--muted);
}
.confirmation .unconfirmed {
  color: var(--amber);
}
.mark,
code,
strong :deep(svg) {
  color: var(--accent);
}
h1,
h2,
p {
  margin: 0;
}
h1 {
  font-size: 25px;
  line-height: 1.4;
}
h2 {
  font-size: 17px;
}
p,
.pairing > span {
  color: var(--muted);
  white-space: pre-line;
}
p {
  margin-top: 10px;
}
.capabilities {
  margin-top: 12px;
  padding: 4px 16px;
  border-radius: var(--radius-popover);
  background: var(--surface);
  border: 1px solid var(--edge);
}
.pairing {
  display: flex;
  align-items: baseline;
  gap: 4px 14px;
  flex-wrap: wrap;
  padding: 12px 0;
}
.pairing + .pairing {
  border-top: 1px solid var(--border);
}
.pairing strong {
  min-width: 84px;
  font-weight: 550;
}
.pairing code {
  min-width: 145px;
}
.pairing span {
  flex: 1 1 210px;
}
.line button,
footer button {
  min-height: 36px;
  padding: 6px 12px;
  font-size: 14px;
}
summary {
  cursor: pointer;
  color: var(--accent);
}
footer {
  border-top: 1px solid var(--border);
  padding-top: 18px;
}
</style>
