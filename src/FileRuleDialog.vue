<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { call } from 'mygo-runtime'
import { FolderOpen, X } from 'lucide-vue-next'
import { message } from './board'
import { isDocument } from './turnChanges'
import { externalAllowed, openMethods, parseExtensions, type FileRule, type OpenMethod } from './fileRules'
import ChoiceMenu from './ChoiceMenu.vue'
import InfoHint from './InfoHint.vue'
import SettingSwitch from './SettingSwitch.vue'

const props = defineProps<{
  rules: FileRule[]
  index: number
  quickExt?: string
  save: (rules: FileRule[]) => void | Promise<void>
}>()
defineEmits<{ close: [] }>()
const initialRules = props.rules
const current = initialRules[props.index]
const quick = props.quickExt
const title = (current ? '编辑' : '添加') + '文件打开规则'
const dialog = ref<HTMLDialogElement>()
const extensions = ref(quick || current?.extensions.join(', ') || '')
const method = ref<OpenMethod>(current?.method ?? (quick && !externalAllowed(quick) ? 'preview' : 'system'))
const app = ref(current?.app || '')
const diff = ref(current?.diff ?? true)
const error = ref('')
const busy = ref(false)

onMounted(() => dialog.value?.showModal())

async function choose() {
  busy.value = true
  error.value = ''
  try {
    const path = await call<string>('Board.PickFileApplication')
    if (path) app.value = path
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}

async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (initialRules !== props.rules) throw Error('文件打开规则已变化，请重新编辑')
    const values = parseExtensions(extensions.value)
    const next = props.rules.slice()
    let at = next.length
    if (current) {
      at = props.index
      // Quick edits are scoped to the selected extension, even within a group.
      const others = quick ? current.extensions.filter((ext) => ext !== quick) : []
      if (others.length) {
        next[at++] = { ...current, extensions: others }
      } else next.splice(at, 1)
    }
    for (const ext of values) {
      if (next.some((r) => r.extensions.includes(ext))) throw Error('.' + ext + ' 已有打开规则，请编辑原规则')
      if (method.value !== 'preview' && !externalAllowed(ext))
        throw Error('.' + ext + ' 不支持外部打开，可选择 CodePaw 预览')
      if (method.value === 'preview' && isDocument('.' + ext))
        throw Error('CodePaw 暂不支持预览 .' + ext + '，请选择外部应用')
    }
    if (method.value === 'app' && !app.value) throw Error('请选择应用程序')
    next.splice(at, 0, {
      extensions: values,
      method: method.value,
      diff: diff.value,
      ...(method.value === 'app' ? { app: app.value } : {}),
    })
    await props.save(next)
    dialog.value?.close()
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="rule-dialog"
    :aria-label="title"
    @close="$emit('close')"
    @cancel="busy && $event.preventDefault()"
  >
    <div class="modal" :inert="busy">
      <header class="row">
        <h3>{{ title }}</h3>
        <button class="icon ml" aria-label="关闭规则编辑" @click="dialog?.close()"><X /></button>
      </header>
      <div class="field">
        <div class="hint-title">
          <label for="file-rule-extensions">扩展名</label>
          <InfoHint
            label="扩展名"
            text="多个扩展名用逗号或空格分隔，大小写不限。可执行文件、脚本和快捷方式等类型不能外部打开。"
          />
        </div>
        <input
          id="file-rule-extensions"
          v-model="extensions"
          autofocus
          autocomplete="off"
          spellcheck="false"
          placeholder="csv, tsv"
          :readonly="!!quick && !!current"
          @keydown.enter.prevent="submit"
        />
      </div>
      <div class="field">
        <div class="hint-title">
          打开方式
          <InfoHint
            label="打开方式"
            text="仅用于 CodePaw 的打开按钮，不修改系统文件关联。内置预览支持文本、Markdown 和常见图片，HTML 显示源码。"
          />
        </div>
        <ChoiceMenu
          kind="field"
          label="打开方式"
          :options="[...openMethods]"
          :value="method"
          match-width
          @change="method = $event as OpenMethod"
        />
        <button v-if="method === 'app'" class="secondary app-path" :title="app" @click="choose">
          <FolderOpen :size="16" /><bdi class="truncate">{{ app || '选择应用程序…' }}</bdi>
        </button>
      </div>
      <SettingSwitch
        v-model="diff"
        label="保留查看变更"
        hint="在已编辑文件卡片中保留增删行数和查看变更入口。二进制文件可能没有可显示的文本差异。关闭后仍可撤销。"
      />
      <div v-if="error" class="red" role="alert">{{ error }}</div>
      <footer class="row">
        <button class="secondary ml" @click="dialog?.close()">取消</button>
        <button class="primary" @click="submit">{{ quick ? '保存规则' : '确定' }}</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.rule-dialog {
  width: min(412px, 100vw - 24px);
  max-height: calc(100dvh - 24px);
}
.modal,
.field {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
  font-size: 14px;
}
.field,
footer {
  gap: 8px;
}
h3 {
  font-size: 16px;
}
input {
  width: 100%;
  border-radius: var(--radius-button);
  padding: 9px 11px;
  background: var(--raised);
  border: 1px solid var(--edge);
  color: var(--text);
}
input:focus {
  border-color: var(--accent);
}
.app-path {
  justify-content: flex-start;
}
.app-path bdi {
  direction: rtl;
  unicode-bidi: plaintext;
}
.red {
  font-size: 13px;
  overflow-wrap: anywhere;
}
</style>
