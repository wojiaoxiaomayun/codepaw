import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  base: './',
  worker: { format: 'es' },
  // Vite's initial scan misses the lazy worker. Discover its dependencies
  // before the first hover so the development page doesn't reload mid-draft.
  optimizeDeps: {
    include: [
      'shiki/core',
      'shiki/engine/oniguruma',
      'shiki/langs',
      'shiki/wasm',
      'shiki/themes/github-dark.mjs',
      'shiki/themes/github-light.mjs',
    ],
  },
})
