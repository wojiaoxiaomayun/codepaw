<script setup lang="ts">
import InfoHint from './InfoHint.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { call } from 'mygo-runtime'
import { Archive, ChevronRight, CloudDownload, FolderInput, Search, X } from 'lucide-vue-next'
import { message } from './board'
import type { Resource } from './resources'

type Source = { name: string; source: string; skillId: string }
type Candidate = { name: string; description: string; path: string }
const emit = defineEmits<{ close: []; ready: [Resource, string, string] }>()
const dialog = ref<HTMLDialogElement>()
const zip = ref(false)
const query = ref('')
const matches = ref<Source[]>()
const skills = ref<Candidate[]>([])
const busy = ref('')
const error = ref('')
let job = ''
let origin = ''
let closed = false
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => {
  closed = true
  release()
})
function release() {
  if (job) void call('Board.ReleaseSkillImport', job).catch(() => {})
  job = ''
}
function reset() {
  release()
  error.value = ''
  matches.value = undefined
  skills.value = []
}
function switchMode(value: boolean) {
  zip.value = value
  reset()
}
function useExample() {
  query.value = 'vercel-labs/skills@find-skills'
  reset()
}
// Accept a skills.sh install snippet as data, never as a shell command.
const parsed = computed(() => {
  const raw = query.value.trim().replace(/^npx\s+skills(?:@latest)?\s+add\s+/, '')
  const source = raw.replace(/^https:\/\/github\.com\//i, '').replace(/^https:\/\/skills\.sh\//i, '')
  const match = source.match(/^([\w.-]+\/[\w.-]+?)(?:\.git)?(?:(?:@|\/|\s+(?:--skill|-s)\s+)([\w.-]+))?\/?$/u)
  return match && { repo: match[1], name: match[2] || '' }
})
async function search() {
  if (busy.value || !query.value.trim()) return
  if (parsed.value) return prepare(parsed.value.repo, parsed.value.name)
  reset()
  if (/[/\\@]|^npx\s|^-/i.test(query.value.trim())) {
    error.value = '请输入技能名、所有者/仓库名，或所有者/仓库名@技能名。'
    return
  }
  busy.value = '正在搜索技能…'
  try {
    matches.value = await call<Source[]>('Board.SearchSkills', query.value.trim())
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = ''
  }
}
async function prepare(source = '', name = '') {
  if (busy.value) return
  release()
  error.value = ''
  busy.value = zip.value ? '正在读取压缩包…' : '正在通过 npx 下载技能…'
  origin = zip.value ? 'ZIP 压缩包' : source
  const id = crypto.randomUUID()
  job = id
  try {
    const items = await call<Candidate[] | null>(
      'Board.PrepareSkillImport',
      id,
      zip.value ? 'zip' : 'remote',
      source,
      name,
    )
    if (closed) {
      await call('Board.ReleaseSkillImport', id)
      return
    }
    if (!items?.length) {
      release()
      return
    }
    skills.value = items
    if (items.length === 1) await open(0)
  } catch (e) {
    error.value = message(e)
    release()
  } finally {
    busy.value = ''
  }
}
async function open(index?: number) {
  error.value = ''
  busy.value = '正在读取技能…'
  try {
    const item =
      index === undefined
        ? await call<Resource | null>('Board.ReadSkill', '')
        : await call<Resource>('Board.ReadImportedSkill', job, index)
    if (!item?.skill || closed) return
    const id = job
    job = ''
    emit('ready', item, id, origin)
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="lib-dialog lib-editor skill-import"
    aria-label="导入技能"
    @cancel.prevent="emit('close')"
  >
    <div class="row editor-head">
      <h2>导入技能</h2>
      <button type="button" class="icon ml" aria-label="关闭" @click="emit('close')"><X /></button>
    </div>
    <form @submit.prevent="search">
      <div class="scroll lib-form editor-body">
        <template v-if="!skills.length">
          <div class="row sources" role="group" aria-label="导入方式">
            <button type="button" :aria-pressed="!zip" :disabled="!!busy" @click="switchMode(false)">
              <CloudDownload :size="17" />远程导入
            </button>
            <button type="button" :aria-pressed="zip" :disabled="!!busy" @click="switchMode(true)">
              <Archive :size="17" />ZIP 导入
            </button>
          </div>
          <div v-if="zip" class="archive">
            <Archive :size="26" class="accent" />
            <div class="hint-title">
              <strong>从本地 ZIP 导入</strong>
              <InfoHint label="ZIP 导入" text="支持包含多个 SKILL.md 的压缩包，解压上限为 128 MB。" />
            </div>
            <button type="button" class="secondary" :disabled="!!busy" @click="prepare()">
              选择 ZIP 文件
            </button>
          </div>
          <div v-else class="lib-label">
            <label for="skill-source">技能名称或 GitHub 仓库</label>
            <div class="row source-query">
              <input
                id="skill-source"
                v-model="query"
                placeholder="输入名称、仓库或 npx skills add 命令"
                :disabled="!!busy"
                @input="reset"
                autofocus
              />
              <button class="primary" :disabled="!!busy || !query.trim()">
                <component :is="parsed ? CloudDownload : Search" :size="16" />{{
                  parsed ? '获取技能' : '搜索'
                }}
              </button>
            </div>
            <small
              >按名称在 skills.sh 搜索，或直接输入
              <button class="example" type="button" :disabled="!!busy" @click="useExample">
                vercel-labs/skills@find-skills
              </button>
            </small>
          </div>
          <div v-if="matches?.length" class="item-list results">
            <button
              type="button"
              v-for="item in matches"
              :key="item.source + '@' + item.skillId"
              :disabled="!!busy"
              @click="prepare(item.source, item.skillId)"
            >
              <span
                ><strong>{{ item.name || item.skillId }}</strong
                ><small>{{ item.source }}@{{ item.skillId }}</small></span
              >
              <CloudDownload :size="17" class="ml" />
            </button>
          </div>
          <p v-else-if="matches && !busy" class="lib-muted">没有匹配的技能，试试输入完整仓库名。</p>
        </template>
        <template v-else>
          <strong>选择要导入的技能 · {{ skills.length }}</strong>
          <div class="item-list results">
            <button
              type="button"
              v-for="(item, i) in skills"
              :key="item.path"
              :disabled="!!busy"
              @click="open(i)"
            >
              <span
                ><strong>{{ item.name }}</strong
                ><small>{{ item.description }}</small
                ><small v-if="item.path !== '.'">{{ item.path }}</small></span
              >
              <ChevronRight :size="17" class="ml" />
            </button>
          </div>
        </template>
        <p v-if="busy" role="status" class="accent">{{ busy }}</p>
        <p v-if="error" class="lib-error" role="alert">{{ error }}</p>
        <small>保存前请核对来源、指令和附属文件。</small>
      </div>
      <div class="footbar">
        <div class="row">
          <button v-if="skills.length" class="plain" type="button" :disabled="!!busy" @click="reset">
            上一步
          </button>
          <button v-else class="plain" type="button" :disabled="!!busy" @click="open()">
            <FolderInput :size="16" />从文件夹导入
          </button>
          <button class="secondary ml" type="button" @click="emit('close')">取消</button>
        </div>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.skill-import {
  width: min(590px, 94vw);
}
.sources {
  flex-wrap: wrap;
}
.sources button {
  color: var(--normal);
  background: var(--side);
  padding: 10px 15px;
  flex: 1;
  border: 1px solid var(--border);
}
.sources button:hover,
.results button:hover {
  background: var(--hover);
}
.sources button[aria-pressed='true'] {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--highlight);
}
.source-query button {
  padding: 10px 14px;
}
.example {
  display: inline;
  color: var(--accent);
  white-space: normal;
  overflow-wrap: anywhere;
}
.archive {
  display: grid;
  justify-items: center;
  text-align: center;
  gap: 12px;
  padding: 22px;
  border: 1px dashed var(--edge);
  border-radius: var(--radius-menu);
}
.results {
  gap: 8px;
}
.results button {
  background: var(--raised);
  text-align: left;
  white-space: normal;
  padding: 12px 14px;
  gap: 14px;
  outline-offset: -2px;
}
.results button span {
  display: grid;
  min-width: 0;
  gap: 4px;
  overflow-wrap: anywhere;
}
.results button svg {
  color: var(--accent);
  flex: none;
}
.results button small {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
