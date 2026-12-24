<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, nextTick, ref } from 'vue'
import { X, Braces } from 'lucide-vue-next'
import ChoiceMenu from './ChoiceMenu.vue'
import ParameterField from './ParameterField.vue'
import { blankParam, validateParam, kinds, presets, relativeDate, type Parameter } from './parameters'
const props = defineProps<{ exclude?: string }>()
const emit = defineEmits<{ save: [p: Parameter, original: string]; remove: [name: string] }>()
const modal = ref<HTMLDialogElement>()
const nameInput = ref<HTMLInputElement>()
const draft = ref(blankParam())
const previous = ref('')
const inherited = ref(false)
const override = ref(false)
const error = ref('')
const options = ref('')
const min = ref(''),
  max = ref('')
const typeOptions = Object.entries(kinds).map(([value, label]) => ({ value, label }))
const dates = computed(() => draft.value.kind === 'range' || draft.value.kind === 'date')
const rules = computed(() => [
  { value: '', label: '固定值或留空' },
  ...presets
    .slice(0, draft.value.kind === 'date' ? 3 : undefined)
    .map(([value, label]) => ({ value, label })),
])
const chosen = computed(() =>
  options.value
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean),
)
let names: string[] = []
async function open(
  p: Parameter | undefined,
  suggestion: string,
  used: string[],
  linked = false,
  custom = false,
) {
  names = used
  draft.value = p ? JSON.parse(JSON.stringify(p)) : blankParam(suggestion)
  previous.value = p?.name || ''
  inherited.value = linked
  override.value = custom
  options.value = p?.options?.join('\n') || ''
  min.value = p?.min?.toString() || ''
  max.value = p?.max?.toString() || ''
  error.value = ''
  await nextTick()
  modal.value?.showModal()
  if (!linked) nameInput.value?.focus()
}
function setKind(kind: string) {
  draft.value = {
    ...blankParam(draft.value.name),
    required: draft.value.required,
    kind: kind as Parameter['kind'],
  }
  options.value = min.value = max.value = error.value = ''
}
function remove() {
  emit('remove', previous.value)
  modal.value?.close()
}
function save() {
  try {
    const p = { ...draft.value, name: draft.value.name.trim() }
    if (previous.value !== p.name && names.includes(p.name)) throw Error('参数已存在，请直接引用')
    if (p.kind === 'single' || p.kind === 'multi') p.options = chosen.value
    if (p.kind === 'number') {
      p.min = min.value.trim() ? Number(min.value) : undefined
      p.max = max.value.trim() ? Number(max.value) : undefined
      if ([p.min, p.max].some((n) => n !== undefined && !Number.isFinite(n)))
        throw Error('请填写有效的数字范围')
    }
    validateParam(p, p.preset ? relativeDate(p.preset, p.kind === 'range') : p.value, false)
    emit('save', p, previous.value)
    modal.value?.close()
  } catch (e) {
    error.value = (e as Error).message
  }
}
defineExpose({ open })
</script>
<template>
  <Teleport defer to=".app">
    <dialog
      class="lib-dialog lib-editor parameter-editor"
      aria-labelledby="param-heading"
      ref="modal"
      @keydown.stop
    >
      <form @submit.prevent="save">
        <header class="editor-head row">
          <Braces :size="20" class="accent" />
          <h2 id="param-heading">{{ inherited ? '引用参数' : previous ? '编辑参数' : '添加参数' }}</h2>
          <InfoHint
            v-if="inherited"
            label="引用参数"
            text="来自引用的资源。可以在这里设置默认值，不会修改原资源。"
          />
          <button type="button" class="icon ml" title="关闭" @click="modal?.close()"><X /></button>
        </header>
        <div class="lib-form editor-body scroll">
          <div class="pair">
            <label
              >参数名称<input
                ref="nameInput"
                aria-label="参数名称"
                v-model="draft.name"
                maxlength="60"
                :disabled="inherited"
                placeholder="输入名称"
                required
            /></label>
            <div class="lib-label">
              参数类型<ChoiceMenu
                kind="field"
                label="参数类型"
                :value="draft.kind"
                :disabled="inherited"
                :options="typeOptions"
                @change="setKind"
              />
            </div>
          </div>
          <label v-if="draft.kind === 'single' || draft.kind === 'multi'"
            >可选项<textarea
              rows="3"
              v-model="options"
              placeholder="每行一个选项"
              :disabled="inherited"
              @input="draft.value = ''"
            />
          </label>
          <div class="pair" v-if="draft.kind === 'number'">
            <label
              >最小值<input v-model="min" inputmode="decimal" :disabled="inherited" placeholder="不限"
            /></label>
            <label
              >最大值<input v-model="max" inputmode="decimal" :disabled="inherited" placeholder="不限"
            /></label>
          </div>
          <div class="lib-label">
            默认值
            <ChoiceMenu
              v-if="dates"
              kind="field"
              label="日期默认值"
              :value="draft.preset || ''"
              :options="rules"
              @change="
                (v) => {
                  draft.preset = v
                  draft.value = ''
                }
              "
            />
            <small v-if="draft.preset"
              >按全局时区计算，当前为 {{ relativeDate(draft.preset, draft.kind === 'range') }}</small
            >
            <ParameterField
              v-else
              defaults
              :param="{ ...draft, options: chosen }"
              :exclude="props.exclude"
              v-model="draft.value"
            />
          </div>
          <label class="row required"
            ><input type="checkbox" :disabled="inherited" v-model="draft.required" />必填</label
          >
          <div class="lib-error" role="alert" v-if="error">{{ error }}</div>
        </div>
        <div class="footbar row">
          <button
            v-if="previous && (!inherited || override)"
            type="button"
            class="plain lib-danger"
            @click="remove"
          >
            {{ inherited ? '恢复继承' : '删除参数' }}
          </button>
          <button type="button" class="plain ml" @click="modal?.close()">取消</button>
          <button class="primary">{{ previous ? '保存参数' : '添加并插入' }}</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>
<style scoped>
.parameter-editor {
  width: min(544px, 94vw);
}
.editor-head,
.footbar {
  gap: 8px;
  flex-wrap: wrap;
}
.editor-body {
  display: grid;
}
.parameter-editor .required {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 9px;
  cursor: pointer;
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
@media (max-width: 560px) {
  .pair {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
