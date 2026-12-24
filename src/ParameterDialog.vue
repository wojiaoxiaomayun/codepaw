<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { Play, X, Eye } from 'lucide-vue-next'
import ParameterField from './ParameterField.vue'
import { parameterRequest as request, resolveParameters, validateParam, type Values } from './parameters'
const dialog = ref<HTMLDialogElement>()
const inputs = ref<Values>({})
const problem = ref('')
const plan = computed(() => {
  if (!request.value) return
  try {
    return resolveParameters(request.value.source, inputs.value)
  } catch {
    return undefined
  }
})
const preview = computed(() => [plan.value?.text, plan.value?.context].filter(Boolean).join('\n\n'))
watch(request, async (r) => {
  dialog.value?.close()
  if (!r) return
  problem.value = ''
  inputs.value = { ...r.seed }
  await nextTick()
  dialog.value?.showModal()
})
function change(name: string, v: string) {
  problem.value = ''
  const previous = inputs.value
  inputs.value = { ...inputs.value, [name]: v }
  try {
    const x = resolveParameters(request.value!.source, inputs.value)
    inputs.value = Object.fromEntries(
      Object.entries(inputs.value).filter(([name]) => Object.hasOwn(x.values, name)),
    )
  } catch (e) {
    inputs.value = previous
    problem.value = (e as Error).message
  }
}
function submit() {
  if (!request.value) return
  try {
    const actual = resolveParameters(request.value.source, inputs.value, true)
    for (const p of actual.fields) validateParam(p, actual.values[p.name], true)
    request.value.done({ ...actual.values })
  } catch (e) {
    problem.value = (e as Error).message
  }
}
</script>
<template>
  <dialog
    class="lib-dialog lib-editor parameter-dialog"
    ref="dialog"
    aria-labelledby="parameters-title"
    @cancel.prevent="request?.done()"
  >
    <form v-if="request" @submit.prevent="submit">
      <header class="editor-head row">
        <h2 id="parameters-title" class="truncate">{{ request.title }}</h2>
        <button type="button" class="icon ml" title="关闭" @click="request.done()"><X /></button>
      </header>
      <div class="lib-form editor-body scroll">
        <div v-for="p of plan?.fields" :key="p.name" class="param-row">
          <strong>{{ p.name }}<span v-if="p.required" class="red"> *</span><small v-else>可选</small></strong>
          <ParameterField
            :param="p"
            :model-value="plan!.values[p.name]"
            @update:model-value="change(p.name, $event)"
          />
        </div>
        <details v-if="preview">
          <summary><Eye :size="16" />预览实际内容</summary>
          <pre class="lib-preview">{{ preview }}</pre>
        </details>
        <p class="lib-error" v-if="!plan">参数或引用已失效，请检查模板。</p>
      </div>
      <div class="footbar row">
        <span v-if="problem" role="alert" class="lib-error">{{ problem }}</span>
        <button type="button" class="plain ml" @click="request.done()">取消</button>
        <button class="primary" :disabled="!plan"><Play :size="15" />{{ request.action }}</button>
      </div>
    </form>
  </dialog>
</template>
<style scoped>
.parameter-dialog {
  width: min(560px, 94vw);
}
.editor-body,
.param-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
}
.param-row {
  gap: 9px;
  font-size: 15px;
  overflow-wrap: anywhere;
}
.param-row small {
  font-weight: 400;
  margin-left: 8px;
  color: var(--muted);
}
summary {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  color: var(--accent);
  padding: 8px 0;
}
.footbar {
  flex-wrap: wrap;
  gap: 8px;
}
.footbar .lib-error {
  flex: 1 1 180px;
}
</style>
