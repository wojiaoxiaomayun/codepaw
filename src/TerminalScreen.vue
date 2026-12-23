<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { call } from 'mygo-runtime'
import { Terminal, type ITheme } from '@xterm/xterm'
import { terminalExcerpt, type TerminalExcerpt } from './terminalOutput'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import { message, openBrowser, toast } from './board'
import type { Run } from './projectCommands'

const props = defineProps<{ cwd: string; active: boolean; light: boolean; task?: Run; preview?: boolean }>()
const emit = defineEmits<{ exit: []; menu: [event: MouseEvent, output: TerminalExcerpt] }>()
const screen = ref<HTMLDivElement>()
const starting = ref(true)
type TerminalStyle = { font?: string; size?: number; cursor?: string; light?: ITheme; dark?: ITheme }
const style = shallowRef<TerminalStyle>({})
const colors = computed(() => ({
  ...theme(props.light),
  ...(props.light ? style.value.light : style.value.dark),
}))
const fit = new FitAddon()
let term: Terminal | undefined
function contextMenu(event: MouseEvent) {
  if (!props.active || !term) return
  if (props.preview) {
    if (term.hasSelection())
      void navigator.clipboard.writeText(term.getSelection()).catch(() => toast('无法访问剪贴板'))
    return
  }
  if (event.ctrlKey && event.button === 2) {
    void paste()
    return
  }
  emit('menu', event, terminalExcerpt(term))
}
const linkHint = ref('')
// Plain URLs and named OSC 8 hyperlinks must both open outside the desktop WebView.
const links = {
  activate(event: MouseEvent, uri: string) {
    if ((!props.preview && !event.ctrlKey) || event.button !== 0 || term?.hasSelection()) return
    void openBrowser(uri)
  },
  hover(_event: MouseEvent, uri: string) {
    linkHint.value = (props.preview ? '在浏览器中打开\n' : 'Ctrl + 鼠标左键在浏览器中打开\n') + uri
  },
  leave() {
    linkHint.value = ''
  },
}
let id = ''
let disposed = false
let frame = 0
let writes = Promise.resolve()
function theme(light: boolean): ITheme {
  return light
    ? {
        background: '#ffffff',
        foreground: '#211d32',
        cursor: '#7041b1',
        selectionBackground: '#d3bbfa85',
        black: '#1b1d20',
        red: '#ae3030',
        green: '#11743b',
        yellow: '#935813',
        blue: '#225ea8',
        magenta: '#8a409c',
        cyan: '#097379',
        white: '#59606d',
        brightBlack: '#6a717e',
        brightRed: '#c23131',
        brightGreen: '#22793a',
        brightYellow: '#966117',
        brightBlue: '#275fc0',
        brightMagenta: '#9344b0',
        brightCyan: '#0c7379',
        brightWhite: '#444955',
      }
    : {
        background: '#1a1727',
        foreground: '#faf8ff',
        cursor: '#d3b5fc',
        selectionBackground: '#b398df60',
        black: '#282c34',
        blue: '#78acfe',
        brightBlue: '#a1c4ff',
        green: '#79ce96',
        yellow: '#ebc582',
        red: '#f49191',
      }
}
function refit() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    if (!term || !props.active || !screen.value?.clientHeight) return
    fit.fit()
  })
}
const observer = new ResizeObserver(() => refit())
async function paste() {
  if (!props.active || !term) return
  if (!id) return toast(starting.value ? '终端正在启动' : '终端已退出')
  const current = id
  let text: string
  try {
    text = await call<string>('Board.TerminalClipboardText', current)
  } catch (e) {
    if (props.active && current === id) toast('读取剪贴板失败 · ' + message(e))
    return
  }
  if (!props.active || current !== id) return
  if (!text) return toast('剪贴板中没有可粘贴的文本')
  term.clearSelection()
  term.focus()
  term.paste(text)
}
function send(data: string) {
  const current = id
  if (!current) return
  // IPC calls run concurrently on the Go side. Serialize keystrokes and pasted text.
  writes = writes
    .then(async () => {
      if (current === id) await call('Board.TerminalWrite', current, data)
    })
    .catch((e) => {
      if (id === current) toast('写入终端失败 · ' + message(e))
    })
}
function close() {
  const current = id
  id = ''
  if (current && !props.task) void call('Board.TerminalClose', current).catch((e) => toast(message(e)))
}
let unsubscribe: (() => void) | undefined
const pending = new Set<() => void>()
function attach(x: Terminal, task: Run) {
  unsubscribe = task.output.subscribe(
    (bytes) =>
      new Promise<void>((resolve) => {
        const done = () => {
          pending.delete(done)
          resolve()
        }
        pending.add(done)
        x.write(bytes, done)
      }),
  )
  starting.value = false
  if (!props.preview && props.active) x.focus()
  syncTask()
}
function syncTask() {
  if (!term || !props.task || props.preview) return
  id = props.task.id
  term.options.disableStdin = !id
  if (id)
    void call('Board.TerminalResize', id, term.cols, term.rows).catch((e) => {
      if (id) toast(message(e))
    })
}
watch(() => props.task?.id, syncTask)
async function run(x: Terminal) {
  try {
    const token = await call<string>('Board.TerminalStart', props.cwd, x.cols, x.rows)
    if (!token) throw Error('请使用 Windows 桌面版打开终端')
    id = token
    if (disposed) return
    starting.value = false
    x.options.disableStdin = false
    if (props.active) x.focus()
    await call('Board.TerminalResize', id, x.cols, x.rows)
    while (!disposed) {
      const encoded = await call<string>('Board.TerminalRead', token)
      if (disposed) return
      if (!encoded) {
        id = ''
        x.writeln('\r\n\x1b[90m终端已退出\x1b[0m')
        break
      }
      const bytes = Uint8Array.from(atob(encoded), (s) => s.charCodeAt(0))
      await new Promise<void>((done) => x.write(bytes, done))
    }
  } catch (e) {
    if (!disposed) x.writeln('\r\n\x1b[31m' + message(e).replace(/[\u0000-\u001f]/g, ' ') + '\x1b[0m')
  } finally {
    close()
    if (!disposed) {
      starting.value = false
      x.options.disableStdin = true
      emit('exit')
    }
  }
}
onMounted(async () => {
  const profile = await call<TerminalStyle>('Board.TerminalStyle').catch(() => undefined)
  if (disposed) return
  style.value = profile || {}
  const { font, size, cursor } = style.value
  const fallback = '"Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace'
  // Windows Terminal uses points. xterm measures its font in CSS pixels.
  const points = size || (font ? 12 : 0)
  const x = (term = new Terminal({
    theme: colors.value,
    cursorBlink: !props.preview,
    cursorStyle:
      cursor === 'bar'
        ? 'bar'
        : cursor === 'underscore' || cursor === 'doubleUnderscore'
          ? 'underline'
          : 'block',
    fontFamily: font ? JSON.stringify(font) + ', ' + fallback : fallback,
    fontSize: props.preview ? 12 : points >= 4 && points <= 72 ? Math.round((points * 96) / 72) : 13,
    lineHeight: font ? 1 : 1.18,
    scrollback: 5000,
    disableStdin: true,
    linkHandler: links,
  }))
  x.loadAddon(fit)
  x.loadAddon(new WebLinksAddon(links.activate, links))
  x.open(screen.value!)
  fit.fit()
  x.onData(send)
  x.attachCustomKeyEventHandler((event) => {
    if (event.ctrlKey && event.code === 'Backquote') return false
    if (event.ctrlKey && event.key.toLowerCase() === 'c' && x.hasSelection()) {
      if (event.type === 'keydown') {
        event.preventDefault()
        void navigator.clipboard.writeText(x.getSelection()).catch(() => toast('无法访问剪贴板'))
        x.clearSelection()
      }
      return false
    }
    return true
  })
  x.onResize(({ cols, rows }) => {
    if (id)
      void call('Board.TerminalResize', id, cols, rows).catch((e) => {
        if (id) toast(message(e))
      })
  })
  observer.observe(screen.value!)
  if (props.task) attach(x, props.task)
  else void run(x)
})
watch(
  () => props.active,
  async (active) => {
    if (!active) return
    await nextTick()
    refit()
    if (!props.preview) term?.focus()
  },
)
watch(colors, (value) => {
  if (term) term.options.theme = value
})
onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(frame)
  observer.disconnect()
  unsubscribe?.()
  pending.forEach((done) => done())
  close()
  term?.dispose()
  term = undefined
})
defineExpose({
  paste,
  focus: () => term?.focus(),
  clearSelection: () => term?.clearSelection(),
  clear: () => {
    term?.clearSelection()
    term?.clear()
    term?.focus()
  },
})
</script>
<template>
  <div
    class="terminal-screen"
    :style="{ backgroundColor: colors.background, color: colors.foreground }"
    :aria-label="'PowerShell · ' + cwd"
    @contextmenu.capture.prevent.stop="contextMenu"
    @mousedown.self="term?.focus()"
  >
    <div ref="screen" class="console-host" :title="linkHint || undefined"></div>
    <span v-if="starting">正在启动 PowerShell…</span>
  </div>
</template>
<style scoped>
.terminal-screen {
  position: relative;
  flex: 1;
  min-height: 0;
  min-width: 0;
  padding: 8px 5px 7px 15px;
  overflow: hidden;
}
.console-host {
  height: 100%;
  width: 100%;
}
.terminal-screen > span {
  position: absolute;
  left: 15px;
  top: 8px;
  font-size: 12px;
  pointer-events: none;
}
.console-host :deep(.xterm-helper-textarea) {
  width: 0;
  height: 0;
  resize: none;
}
</style>
