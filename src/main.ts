import { createApp } from 'vue'
import App from './App.vue'
import { initializeTodos } from './todos'
import { initializeQueue } from './todoRuns'
import { importProfile } from './recovery'
import { prepareWorkspace } from './workspace'
import { startStore } from './store'
import { initTimeZone } from './timeZone'
import { installTooltips } from './tooltip'
import './radius.css'
import './style.css'
import './panes.css'
import './markdown.css'
import './motion.css'

// Older WebView2 runtimes lack the native menu hook. Keep app handlers running.
window.addEventListener('contextmenu', (event) => event.preventDefault(), { capture: true })

async function boot() {
  const loading = window.setTimeout(() => {
    const status = document.createElement('p')
    status.setAttribute('role', 'status')
    status.style.cssText = 'padding:48px;color-scheme:dark;color:CanvasText'
    status.textContent = '正在打开工作区…'
    document.querySelector('#app')?.replaceChildren(status)
  }, 1200)
  try {
    await startStore()
    await importProfile()
    await initTimeZone()
    await initializeTodos()
    await prepareWorkspace()
    initializeQueue()
    installTooltips()
    createApp(App).mount('#app')
  } catch (err) {
    const panel = document.createElement('section')
    panel.style.cssText = 'padding:48px;max-width:720px;overflow-wrap:anywhere;color-scheme:dark;color:CanvasText'
    const retry = document.createElement('button')
    retry.className = 'primary'
    retry.textContent = '重试'
    retry.onclick = () => location.reload()
    const detail = document.createElement('p')
    detail.textContent = '工作区启动失败 · ' + String(err)
    panel.append(detail, retry)
    document.querySelector('#app')?.replaceChildren(panel)
  } finally {
    clearTimeout(loading)
  }
}
void boot()
