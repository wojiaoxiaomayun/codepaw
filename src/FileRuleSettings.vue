<script setup lang="ts">
import { computed, ref } from 'vue'
import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-vue-next'
import { defaultFileRules, fileRules, methodName, type FileRule } from './fileRules'
import FileRuleDialog from './FileRuleDialog.vue'

const draft = defineModel<FileRule[]>()
const rules = computed(() => draft.value ?? fileRules.value)
const edit = ref<number>()
function update(rules: FileRule[]) {
  draft.value = rules
}
function toggleDiff(index: number) {
  update(rules.value.map((r, i) => (index === i ? { ...r, diff: !r.diff } : r)))
}
function names(rule: FileRule) {
  return rule.extensions.map((ext) => '.' + ext).join(' · ')
}
</script>

<template>
  <div class="rules">
    <div class="row tools">
      <button class="secondary" @click="edit = -1"><Plus :size="15" />添加规则</button>
      <button class="plain" @click="update(defaultFileRules)"><RotateCcw :size="14" />重置规则</button>
    </div>
    <div class="rule-list scroll">
      <div v-if="!rules.length" class="empty">暂无打开规则</div>
      <div v-for="(rule, i) in rules" :key="rule.extensions.join(',')" class="row rule">
        <button
          class="details"
          :aria-label="'编辑 ' + names(rule)"
          :title="rule.app || '编辑打开规则'"
          @click="edit = i"
        >
          <span>
            <b>{{ names(rule) }}</b>
            {{ methodName(rule) }}
          </span>
          <Pencil :size="14" />
        </button>
        <div class="row actions">
          <label class="row"
            >保留查看变更
            <input
              type="checkbox"
              class="ui-switch"
              role="switch"
              :aria-label="names(rule) + ' 保留查看变更'"
              :checked="rule.diff"
              @change="toggleDiff(i)"
            />
          </label>
          <button
            class="icon"
            :title="'删除 ' + names(rule)"
            @click="update(rules.filter((_, j) => j !== i))"
          >
            <Trash2 />
          </button>
        </div>
      </div>
    </div>
    <FileRuleDialog
      v-if="edit !== undefined"
      :index="edit"
      :rules="rules"
      :save="update"
      @close="edit = undefined"
    />
  </div>
</template>

<style scoped>
.rules {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  min-height: 0;
  font-size: 13px;
}
.rule-list {
  min-height: 72px;
}
.tools {
  flex: none;
}
.tools,
.rule {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 0;
}
.tools button {
  padding: 6px 10px;
}
.rule {
  border-top: 1px solid var(--border);
  padding: 5px 0;
}
.details {
  flex: 1;
  min-width: 0;
  justify-content: space-between;
  text-align: left;
  color: var(--muted);
  padding: 4px 8px;
}
.details span {
  overflow-wrap: anywhere;
}
.details b {
  display: block;
  font-size: 14px;
  font-weight: 550;
  color: var(--text);
  margin-bottom: 3px;
}
label {
  cursor: pointer;
  color: var(--normal);
}
.actions,
label {
  gap: 10px;
}
.actions .icon:hover {
  color: var(--red);
}
.empty {
  padding: 28px 0;
  text-align: center;
  color: var(--muted);
}
@container (max-width: 370px) {
  .details {
    flex-basis: 100%;
  }
  .actions {
    padding-left: 8px;
    justify-content: space-between;
    width: 100%;
  }
}
</style>
