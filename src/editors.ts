import { shallowRef, ref } from 'vue'
import { call } from 'mygo-runtime'
import { message, toast } from './board'

export type ProjectEditor = { name: string; path: string; icon?: string }
export const savedEditors = shallowRef<ProjectEditor[]>([])
export const editorLoadError = ref('')

export async function loadEditors() {
  if (window.mygo?.platform !== 'win32') return
  try {
    const list = await call<ProjectEditor[]>('Board.ListEditors')
    if (Array.isArray(list)) savedEditors.value = list
    editorLoadError.value = ''
  } catch (e) {
    editorLoadError.value = message(e)
  }
}

export async function saveEditors(list: ProjectEditor[]) {
  const editors = list.map((editor) => ({ ...editor, name: editor.name.trim() }))
  if (editors.some((editor) => !editor.name)) throw new Error('请填写编辑器名称')
  await call(
    'Board.SaveEditors',
    editors.map(({ name, path }) => ({ name, path })),
  )
  savedEditors.value = editors
}

export async function openInEditor(editor: ProjectEditor, cwd: string) {
  try {
    await call('Board.OpenInEditor', editor.path, cwd)
  } catch (e) {
    toast('无法用 ' + editor.name + ' 打开项目 · ' + message(e))
  }
}
