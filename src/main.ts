import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import './panes.css'
import './markdown.css'
import './motion.css'

// Older WebView2 runtimes lack the native menu hook. Keep app handlers running.
window.addEventListener('contextmenu', (event) => event.preventDefault(), { capture: true })

createApp(App).mount('#app')
