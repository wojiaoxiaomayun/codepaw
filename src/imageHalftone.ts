export const pitch = 20
const duration = 1600

export function smooth(value: number) {
  const x = Math.max(0, Math.min(1, value))
  return x * x * (3 - 2 * x)
}

// Reduce the decoded picture to one RGBA sample per cell only once. Keeping
// alpha here lets transparent areas of a generated PNG stay transparent.
function palette(image: HTMLImageElement, columns: number, rows: number) {
  const sample = document.createElement('canvas')
  sample.width = columns
  sample.height = rows
  const context = sample.getContext('2d')
  if (!context) return
  try {
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, columns, rows)
    return context.getImageData(0, 0, columns, rows).data
  } catch {
    // A WebView can display a resource but deny reading its pixels.
    return
  }
}

export function revealHalftone(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  light: boolean,
  initial: (u: number, v: number) => { radius: number; alpha: number },
  done: () => void,
) {
  const { clientWidth: width, clientHeight: height } = ctx.canvas
  if (!width || !height) return
  const columns = Math.max(1, Math.round(width / pitch))
  const rows = Math.max(1, Math.round(height / pitch))
  const colors = palette(image, columns, rows)
  if (!colors) return
  const halfDiagonal = Math.hypot(width, height) / 2
  const cells = Array.from({ length: columns * rows }, (_, i) => {
    const u = ((i % columns) + 0.5) / columns
    const v = (Math.floor(i / columns) + 0.5) / rows
    const dx = (u - 0.5) * width
    const dy = (v - 0.5) * height
    return { dx, dy, distance: Math.hypot(dx, dy), ...initial(u, v) }
  })

  // The real image focuses behind the coloured dots. Use its animation as
  // the single clock, including on a slow frame or after a tab switch.
  const focus = image.animate(
    [
      { opacity: 0, filter: 'blur(10px)', transform: 'scale(1.08)' },
      { opacity: 0, filter: 'blur(10px)', transform: 'scale(1.08)', offset: 0.34 },
      {
        opacity: 1,
        filter: 'blur(6px)',
        transform: 'scale(1.05)',
        offset: 0.52,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
      { opacity: 1, filter: 'blur(0)', transform: 'scale(1)' },
    ],
    duration,
  )
  focus.onfinish = done
  focus.oncancel = done
  const ink = light ? 0 : 255
  const radius = Math.min(width / columns, height / rows) / 2
  let frame = 0
  const paint = () => {
    const t = Number(focus.currentTime) / duration
    ctx.clearRect(0, 0, width, height)
    if (t >= 0.59) return
    const tint = smooth(t / 0.16)
    const grow = smooth((t - 0.04) / 0.34)
    const fade = smooth((t - 0.4) / 0.19)
    const zoom = 1 + 0.08 * smooth(t / 0.34) - 0.03 * fade
    const front = t * 2.35 * halfDiagonal
    const band = 0.12 * halfDiagonal
    const channel = (i: number) => Math.round(ink + (colors[i] - ink) * tint)
    for (const [i, cell] of cells.entries()) {
      const z = (0.75 * (cell.distance - front)) / band
      const push = 12 * z * Math.exp(-z * z) * tint * (1 - fade)
      const scale = zoom + push / Math.max(1, cell.distance)
      const index = 4 * i
      ctx.fillStyle = `rgb(${channel(index)},${channel(index + 1)},${channel(index + 2)})`
      ctx.globalAlpha = (cell.alpha * (1 - tint) + (colors[index + 3] / 255) * tint) * (1 - fade)
      ctx.beginPath()
      ctx.arc(
        width / 2 + cell.dx * scale,
        height / 2 + cell.dy * scale,
        cell.radius + (radius * zoom - cell.radius) * grow,
        0,
        Math.PI * 2,
      )
      ctx.fill()
    }
    // Confine the moving highlight to the coloured dots, preserving their
    // alpha even over a transparent picture.
    const glow = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.max(0, front - 2 * band),
      width / 2,
      height / 2,
      front + 2 * band,
    )
    glow.addColorStop(0, 'transparent')
    glow.addColorStop(0.25, '#508cff')
    glow.addColorStop(0.42, '#a06eff')
    glow.addColorStop(0.58, '#ff6eb4')
    glow.addColorStop(0.75, '#ffbe8c')
    glow.addColorStop(1, 'transparent')
    ctx.globalCompositeOperation = 'source-atop'
    ctx.globalAlpha = (light ? 0.12 : 0.16) * tint
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, width, height)
    ctx.globalCompositeOperation = 'source-over'
    frame = requestAnimationFrame(paint)
  }
  paint()
  return () => {
    cancelAnimationFrame(frame)
    focus.oncancel = null
    focus.onfinish = null
    focus.cancel()
  }
}
