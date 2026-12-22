import { computed } from 'vue'
import { Folder } from 'lucide-vue-next'
import type { Choice } from './ChoiceMenu.vue'
import { groupFilter, nameOf, sections } from './board'
import { projectGroups } from './groups'

export const projectOptions = computed<Choice[]>(() => {
  const ordered = [...sections.value].sort(
    (a, b) => Number(b.id === groupFilter.value) - Number(a.id === groupFilter.value),
  )
  const names = new Set<string>()
  const repeated = new Set<string>()
  for (const { paths } of ordered)
    for (const path of paths) {
      const name = nameOf(path).toLowerCase()
      if (names.has(name)) repeated.add(name)
      names.add(name)
    }
  return ordered.flatMap((group) =>
    group.paths.map((path) => ({
      value: path,
      label: nameOf(path),
      hint: repeated.has(nameOf(path).toLowerCase()) ? path : undefined,
      group: projectGroups.value.length ? group : undefined,
      icon: Folder,
    })),
  )
})
