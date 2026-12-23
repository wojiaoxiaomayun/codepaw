import { createHighlighterCore } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'
import { bundledLanguages } from 'shiki/langs'
import dark from 'shiki/themes/github-dark.mjs'
import light from 'shiki/themes/github-light.mjs'

const highlighter = createHighlighterCore({
  themes: [dark, light],
  engine: createOnigurumaEngine(import('shiki/wasm')),
})

const languages: Record<string, string> = {
  dockerfile: 'docker',
  makefile: 'make',
  '.env': 'dotenv',
  cjs: 'javascript',
  mjs: 'javascript',
  mts: 'typescript',
  cts: 'typescript',
  h: 'c',
  hpp: 'cpp',
  cc: 'cpp',
  cs: 'csharp',
  htm: 'html',
  ps1: 'powershell',
  sh: 'shellscript',
  zsh: 'shellscript',
  yml: 'yaml',
  rs: 'rust',
  py: 'python',
  gradle: 'groovy',
  rb: 'ruby',
  kt: 'kotlin',
}

let latest = 0
self.onmessage = async ({ data: { id, path, code, light } }) => {
  latest = id
  const name = path.split('/').pop().toLowerCase()
  const ext = name.split('.').pop()
  const lang = languages[name] || languages[ext] || ext
  try {
    if (!Object.hasOwn(bundledLanguages, lang)) return
    const engine = await highlighter
    if (!engine.getLoadedLanguages().includes(lang))
      await engine.loadLanguage(bundledLanguages[lang as keyof typeof bundledLanguages]())
    if (latest !== id) return
    const { tokens } = engine.codeToTokens(code, {
      lang,
      theme: light ? 'github-light' : 'github-dark',
    })
    self.postMessage({
      id,
      tokens: tokens.map((row) => row.map(({ content, color }) => ({ content, color }))),
    })
  } catch {
    // The view already contains normal, selectable plain text.
  }
}
