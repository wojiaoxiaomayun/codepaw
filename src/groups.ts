import { computed } from 'vue'
import { profileKeys, profileValue, saveProfile } from './profile'

export const swatches = [
  ['薄荷绿', '#68c8a6'],
  ['雾蓝', '#70b5f4'],
  ['紫罗兰', '#b098f8'],
  ['暖橙', '#eda768'],
  ['珊瑚红', '#f18791'],
  ['青柠', '#a7cf68'],
  ['湖蓝', '#57c8d5'],
] as const
export type ProjectGroup = { id: string; name: string; color: string; paths: string[] }
export const ungrouped = 'unsorted'
const storageKey = profileKeys.groups
type Library = { groups: ProjectGroup[]; collapsed: string[] }

export function normalize(s: string) {
  return s
    .replace(/^\\\\\?\\UNC\\/i, '\\\\')
    .replace(/^\\\\\?\\/, '')
    .replaceAll('/', '\\')
    .replace(/\\+$/, '')
    .toLowerCase()
}
function distinct(paths: string[]) {
  const seen = new Set<string>()
  return paths.filter((path) => {
    if (typeof path !== 'string' || !path || seen.has(normalize(path))) return false
    seen.add(normalize(path))
    return true
  })
}
function read(raw: string): Library {
  try {
    const data = JSON.parse(raw || '{}')
    if (
      Array.isArray(data.groups) &&
      data.groups.every(
        (g: ProjectGroup) =>
          g &&
          typeof g.id === 'string' &&
          typeof g.name === 'string' &&
          swatches.some(([, c]) => c === g.color) &&
          Array.isArray(g.paths) &&
          g.paths.every((p) => typeof p === 'string'),
      )
    ) {
      return {
        groups: data.groups,
        collapsed: Array.isArray(data.collapsed) ? data.collapsed : [],
      }
    }
  } catch {
    /* Keep the project list usable if the preference was damaged. */
  }
  return { groups: [], collapsed: [] }
}
const stored = computed(() => profileValue(storageKey))
const library = computed(() => read(stored.value))
export const projectGroups = computed(() => library.value.groups)
export const collapsedGroups = computed(() => library.value.collapsed)
export const owners = computed(
  () => new Map(projectGroups.value.flatMap((g) => g.paths.map((p) => [normalize(p), g] as const))),
)

function save(next: Library) {
  return saveProfile(storageKey, next, stored.value)
}
// Groups only decorate the Codex catalog. No local additions or exclusions.
export function forgetMembership(path: string) {
  const key = normalize(path)
  if (!owners.value.has(key)) return
  return save({
    ...library.value,
    groups: projectGroups.value.map((g) => ({ ...g, paths: g.paths.filter((p) => normalize(p) !== key) })),
  })
}
export function foldGroup(id: string, folded: boolean) {
  const collapsed = collapsedGroups.value.filter((x) => x !== id)
  if (folded) collapsed.push(id)
  return save({ ...library.value, collapsed })
}

// Paths are stable Windows directory identities. Moving a membership never touches files.
export function saveGroup(group: ProjectGroup) {
  const paths = distinct(group.paths)
  const keys = new Set(paths.map(normalize))
  const groups = projectGroups.value.map((g) =>
    g.id === group.id ? { ...group, paths } : { ...g, paths: g.paths.filter((p) => !keys.has(normalize(p))) },
  )
  if (!groups.some((g) => g.id === group.id)) groups.push({ ...group, paths })
  return save({ groups, collapsed: collapsedGroups.value.filter((id) => id !== group.id) })
}
export function removeGroup(id: string) {
  const group = projectGroups.value.find((g) => g.id === id)
  if (!group) return
  return save({
    ...library.value,
    groups: projectGroups.value.filter((g) => g.id !== id),
    collapsed: collapsedGroups.value.filter((x) => x !== id && x !== ungrouped),
  })
}
export function moveProject(path: string, id: string) {
  const owner = owners.value.get(normalize(path))
  if ((owner?.id || ungrouped) === id) return
  const group = projectGroups.value.find((g) => g.id === id)
  if (group) return saveGroup({ ...group, paths: [...group.paths, path] })
  else if (owner && id === ungrouped) {
    const groups = projectGroups.value.map((g) =>
      g.id === owner.id ? { ...g, paths: g.paths.filter((p) => normalize(p) !== normalize(path)) } : g,
    )
    return save({
      ...library.value,
      groups,
      collapsed: collapsedGroups.value.filter((x) => x !== ungrouped),
    })
  }
}
export function shiftGroup(id: string, delta: number) {
  const groups = [...projectGroups.value]
  const index = groups.findIndex((g) => g.id === id)
  if (index < 0 || !groups[index + delta]) return
  groups.splice(index + delta, 0, ...groups.splice(index, 1))
  return save({ ...library.value, groups })
}
