import { computed, onDeactivated, ref, watch } from 'vue'
import { message } from './board'
import { byId, expandResources, type Resource } from './resources'
import { writeStore } from './store'
import { completeParameters } from './parameters'
import { hasSecret } from './sensitiveText'

export const cloneResource = (r: Resource): Resource => JSON.parse(JSON.stringify(r))

function suspicious(r: Resource) {
  return [
    r.name,
    r.text,
    r.tags,
    r.environment || '',
    r.skill?.description || '',
    r.mcp?.url || '',
    r.mcp?.command || '',
    ...(r.mcp?.args || []),
    ...r.fields.map((f) => f.name + '=' + f.value),
    ...(r.params || []).map((p) => p.name + '=' + p.value),
  ].some(hasSecret)
}
function validate(r: Resource) {
  if (!r.name.trim()) throw Error('请填写名称')
  if (r.fields.some((f) => !f.name.trim())) throw Error('请填写自定义字段名')
  if (!r.skill && !r.mcp) {
    const text = [r.text, ...r.fields.map((f) => f.value)].join('\n')
    r.params = completeParameters({ text, refs: r.refs, params: r.params }, false, r)
  }
  expandResources([r.id], r)
}

export function useResourceDraft() {
  const draft = ref<Resource>()
  const saved = ref('')
  const problem = ref('')
  const saving = ref(false)
  // Explicit imports and role handoffs must remain cancellable until accepted.
  const review = ref(false)
  const data = computed(() => JSON.stringify(draft.value))
  const dirty = computed(() => !!draft.value && saved.value !== data.value)
  const unsafe = computed(() => dirty.value && !!draft.value && suspicious(draft.value))
  const current = computed(() => draft.value && byId(draft.value.id))
  const conflict = computed(
    () => !saving.value && !!draft.value?.revision && current.value?.revision !== draft.value.revision,
  )
  const explicit = computed(() => review.value || !!draft.value?.skillEdits?.remove?.length)
  let timer: number | undefined
  let pending: Promise<boolean> | undefined
  function load(r?: Resource, confirm = false) {
    clearTimeout(timer)
    draft.value = r && cloneResource(r)
    saved.value = confirm ? '' : data.value
    review.value = confirm
    problem.value = ''
  }
  async function save() {
    const r = draft.value!
    const before = data.value
    saving.value = true
    problem.value = ''
    try {
      const copy = cloneResource(r)
      validate(copy)
      await writeStore('SaveResource', copy)
      const stored = byId(r.id)
      if (!stored || stored.revision === copy.revision) throw Error('工作区尚未同步，请刷新后重试')
      if (draft.value !== r) return true
      // A write can finish while the user is typing. Carry the new revision and
      // file metadata forward, without resetting the editor or its selection.
      if (data.value === before) {
        draft.value = cloneResource(stored)
        saved.value = data.value
      } else {
        r.revision = stored.revision
        if (r.skill && stored.skill) {
          Object.assign(r.skill, {
            hash: stored.skill.hash,
            dir: stored.skill.dir,
            files: stored.skill.files,
          })
          delete r.skillEdits
        }
        saved.value = JSON.stringify(stored)
      }
      review.value = false
      return true
    } catch (e) {
      problem.value = message(e)
      return false
    } finally {
      saving.value = false
    }
  }
  async function flush(accept = false): Promise<boolean> {
    clearTimeout(timer)
    if (pending && !(await pending)) return false
    while (dirty.value) {
      if (conflict.value || unsafe.value) return false
      if (explicit.value && !accept) {
        problem.value = '请先保存或取消当前修改'
        return false
      }
      pending ??= save().finally(() => {
        pending = undefined
      })
      if (!(await pending)) return false
      accept = false
    }
    return true
  }
  watch(data, () => {
    clearTimeout(timer)
    problem.value = ''
    if (!dirty.value || !draft.value || conflict.value || unsafe.value) return
    if (!explicit.value) timer = window.setTimeout(() => void flush(), 650)
  })
  watch([current, saving], () => {
    if (
      !saving.value &&
      !dirty.value &&
      draft.value?.revision &&
      current.value?.revision !== draft.value.revision
    )
      load(current.value)
  })
  onDeactivated(() => {
    if (!explicit.value) void flush()
  })
  return { draft, current, dirty, conflict, problem, unsafe, explicit, saving, load, flush }
}
