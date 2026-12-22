import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const root = new URL('../../', import.meta.url)
const accents = JSON.parse(readFileSync(new URL('src/accents.json', root), 'utf8'))

// Share the sidebar's artwork and accent lighting with the native window and shortcuts.
const png = readFileSync(new URL('public/codepaw.png', root)).toString('base64')
const source = readFileSync(new URL('src/codepaw.svg', root), 'utf8').replace(
  '/codepaw.png',
  'data:image/png;base64,' + png,
)
mkdirSync(new URL('dist/icons/', root), { recursive: true })
for (const [id, colors] of Object.entries(accents)) {
  for (const mode of ['dark', 'light']) {
    const svg = source.replaceAll('currentColor', colors[mode])
    const icon = new Resvg(svg, { font: { loadSystemFonts: false } }).render()
    writeFileSync(new URL(`dist/icons/${id}-${mode}.png`, root), icon.asPng())
  }
}
