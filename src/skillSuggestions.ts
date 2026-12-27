import { computed, ref, watch } from 'vue'
import { Sparkles } from 'lucide-vue-next'
import { message, request } from './board'
import { attachResource, type Draft } from './draft'
import { normalize } from './groups'
import { label, librarySkills, matches } from './resources'

type Skill = {
  name: string
  path: string
  enabled: boolean
  description: string
  shortDescription?: string
  scope?: string
}
export const skillSources = ['全局', '项目内', '资源库'] as const
export type SkillSource = (typeof skillSources)[number]
type SkillOption = {
  label: string
  note: string
  icon: typeof Sparkles
  tag?: string
  title: string
  run: () => void
}
const scopeLabels: Record<string, string> = { system: '内置', admin: '管理员', plugin: '插件' }

function projectSkill(skill: Skill, cwd: string) {
  if (skill.scope) return skill.scope === 'repo' || skill.scope === 'project'
  return !!cwd && normalize(skill.path).startsWith(normalize(cwd) + '\\')
}

export function useSkillSuggestions(
  props: { cwd: string; draft: Draft; noAppSkill?: boolean },
  token: () => string | undefined,
  removeToken: () => void,
) {
  const source = ref<SkillSource | '全部'>('全部')
  const query = ref('')
  const installed = ref<Skill[]>([])
  const pending = ref(false)
  const error = ref('')
  watch(token, (text) => {
    query.value = text ?? ''
    if (text === undefined) source.value = '全部'
  })
  // Typing and switching groups filter the same snapshot, including while the request is pending.
  watch([() => token() !== undefined, () => props.cwd], async ([open, cwd], _, cleanup) => {
    installed.value = []
    error.value = ''
    pending.value = open
    if (!open) return
    let stale = false
    cleanup(() => {
      stale = true
    })
    try {
      const result = await request<{ data: { skills: Skill[] }[] }>('skills/list', {
        cwds: cwd ? [cwd] : [],
        forceReload: true,
      })
      if (!stale) installed.value = result.data.flatMap((entry) => entry.skills).filter((s) => s.enabled)
    } catch (e) {
      if (!stale) error.value = message(e)
    } finally {
      if (!stale) pending.value = false
    }
  })

  const groups = computed(() => {
    const q = query.value.trim().toLowerCase()
    const global: SkillOption[] = []
    const project: SkillOption[] = []
    for (const skill of installed.value) {
      const local = projectSkill(skill, props.cwd)
      if (local && !props.cwd) continue
      const tag = scopeLabels[skill.scope || '']
      if (
        q &&
        ![skill.name, skill.shortDescription, skill.description, tag].join(' ').toLowerCase().includes(q)
      )
        continue
      const group = local ? project : global
      group.push({
        label: skill.name,
        note: skill.shortDescription || skill.description,
        tag,
        icon: Sparkles,
        title: [skill.description, skill.path].filter(Boolean).join('\n'),
        run() {
          removeToken()
          const files = props.draft.files
          if (!files.some((f) => f.kind === 'skill' && f.data === skill.path))
            files.push({ kind: 'skill', name: skill.name, data: skill.path, size: 0, cwd: props.cwd })
        },
      })
    }
    const library = librarySkills.value
      .filter((r) => (!props.noAppSkill || !r.builtin) && matches(r, q))
      .map((r) => ({
        label: r.name,
        note: r.skill?.description || '',
        icon: Sparkles,
        title: [r.skill?.description, label(r)].filter(Boolean).join('\n'),
        run() {
          removeToken()
          attachResource(props.draft, r)
        },
      }))
    return { 全局: global, 项目内: project, 资源库: library }
  })
  const rows = computed(() =>
    skillSources
      .filter((key) => source.value === '全部' || source.value === key)
      .flatMap((key) => groups.value[key].map((row) => ({ ...row, source: key }))),
  )
  const needsProject = computed(() => source.value === '项目内' && !props.cwd)
  const loading = computed(
    () => pending.value && source.value !== '资源库' && !needsProject.value && !rows.value.length,
  )
  const status = computed(() => {
    if (needsProject.value) return '请先选择项目'
    if (source.value !== '资源库' && error.value) return error.value
    if (query.value.trim()) return '未找到匹配的技能'
    return source.value === '全部' ? '暂无可用技能' : source.value + '暂无可用技能'
  })
  return { source, query, groups, rows, loading, status }
}
