import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const root = new URL('../../', import.meta.url)
const source = readFileSync(new URL('src/board.svg', root), 'utf8')

function render(path, svg) {
  const icon = new Resvg(svg, { font: { loadSystemFonts: false } }).render()
  writeFileSync(new URL(path, root), icon.asPng())
}

function mix(color, shade, amount) {
  return color.replace(/[0-9a-f]{2}/gi, (hex) => {
    const channel = Math.round(parseInt(hex, 16) * (1 - amount) + shade * amount)
    return channel.toString(16).padStart(2, '0')
  })
}

function themed(color, mode) {
  const stops = [mix(color, 255, 0.28), color, mix(color, 0, 0.07), mix(color, 0, 0.21)]
  const svg = source.replace(/<linearGradient id="boardFront"[^]*?<\/linearGradient>/, (front) =>
    front.replace(/#[0-9a-f]{6}/gi, () => stops.shift()),
  )
  return mode === 'light' ? svg.replace('stroke="url(#boardInk)"', 'stroke="#ffffff"') : svg
}

if (process.argv.includes('--themes')) {
  const accents = JSON.parse(readFileSync(new URL('src/accents.json', root), 'utf8'))
  mkdirSync(new URL('dist/icons/', root), { recursive: true })
  for (const [id, colors] of Object.entries(accents)) {
    for (const mode of ['dark', 'light']) {
      render(`dist/icons/${id}-${mode}.png`, themed(colors[mode], mode))
    }
  }
} else {
  render('public/board.png', source)
}
