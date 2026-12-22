import { computed, ref } from 'vue'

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
const storageKey = 'codepaw.projectGroups.v1'
type Library = { groups: ProjectGroup[]; collapsed: string[]; loose: string[] }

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
function read(): Library {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || '{}')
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
        loose: distinct(data.loose || []),
      }
    }
  } catch {
    /* Keep the project list usable if the preference was damaged. */
  }
  return { groups: [], collapsed: [], loose: [] }
}
const library = ref<Library>(read())
export const projectGroups = computed(() => library.value.groups)
export const collapsedGroups = computed(() => library.value.collapsed)
export const libraryPaths = computed(() => [
  ...projectGroups.value.flatMap((g) => g.paths),
  ...library.value.loose,
])
export const owners = computed(
  () => new Map(projectGroups.value.flatMap((g) => g.paths.map((p) => [normalize(p), g] as const))),
)

window.addEventListener('storage', (event) => {
  if (event.key === storageKey) library.value = read()
})

function save(next: Library) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next))
  } catch {
    throw new Error('分组保存失败，请检查本地存储。')
  }
  library.value = next
}
export function foldGroup(id: string, folded: boolean) {
  const collapsed = collapsedGroups.value.filter((x) => x !== id)
  if (folded) collapsed.push(id)
  save({ ...library.value, collapsed })
}

// Paths are stable Windows directory identities. Moving a membership never touches files.
export function saveGroup(group: ProjectGroup) {
  const paths = distinct(group.paths)
  const keys = new Set(paths.map(normalize))
  const previous = projectGroups.value.find((g) => g.id === group.id)
  const loose = distinct([...library.value.loose, ...(previous?.paths || [])]).filter(
    (p) => !keys.has(normalize(p)),
  )
  const groups = projectGroups.value.map((g) =>
    g.id === group.id ? { ...group, paths } : { ...g, paths: g.paths.filter((p) => !keys.has(normalize(p))) },
  )
  if (!previous) groups.push({ ...group, paths })
  save({ groups, loose, collapsed: collapsedGroups.value.filter((id) => id !== group.id) })
}
export function removeGroup(id: string) {
  const group = projectGroups.value.find((g) => g.id === id)
  if (!group) return
  save({
    groups: projectGroups.value.filter((g) => g.id !== id),
    loose: distinct([...library.value.loose, ...group.paths]),
    collapsed: collapsedGroups.value.filter((x) => x !== id && x !== ungrouped),
  })
}
export function moveProject(path: string, id: string) {
  const owner = owners.value.get(normalize(path))
  if ((owner?.id || ungrouped) === id) return
  const group = projectGroups.value.find((g) => g.id === id)
  if (group) saveGroup({ ...group, paths: [...group.paths, path] })
  else if (owner && id === ungrouped) {
    const groups = projectGroups.value.map((g) =>
      g.id === owner.id ? { ...g, paths: g.paths.filter((p) => normalize(p) !== normalize(path)) } : g,
    )
    save({
      groups,
      collapsed: collapsedGroups.value.filter((x) => x !== ungrouped),
      loose: distinct([...library.value.loose, path]),
    })
  }
}
export function shiftGroup(id: string, delta: number) {
  const groups = [...projectGroups.value]
  const index = groups.findIndex((g) => g.id === id)
  if (index < 0 || !groups[index + delta]) return
  groups.splice(index + delta, 0, ...groups.splice(index, 1))
  save({ ...library.value, groups })
}
