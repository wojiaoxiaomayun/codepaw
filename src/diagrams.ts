// Accept explicit Mermaid fences and unambiguous headers in plain code blocks.
// A language such as js or dot always keeps its own code renderer.
export function isDiagram(info: string, source: string) {
  const lang = info.trim().split(/\s+/, 1)[0].toLowerCase()
  if (lang === 'mermaid' || lang === 'mmd') return true
  if (lang && !['text', 'plaintext', 'diagram', 'flowchart'].includes(lang)) return false
  const header = source
    .trimStart()
    .replace(/^---\n[\s\S]*?\n---\s*\n/, '')
    .replace(/^(?:%%[^\n]*\n\s*)+/, '')
  return (
    /^(?:flowchart|graph)\s+(?:TD|TB|BT|LR|RL)\b/.test(header) ||
    /^(?:sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gitGraph|requirementDiagram|C4(?:Context|Container|Component|Dynamic|Deployment))\b/.test(
      header,
    ) ||
    /^(?:gantt|journey|mindmap|timeline|quadrantChart|kanban|(?:xychart|sankey|block|packet|architecture|radar|treemap)(?:-beta)?)[ \t]*\n/.test(
      header,
    ) ||
    /^pie(?:\s+showData)?(?:\s+title\b|[ \t]*\n)/.test(header)
  )
}

export type DiagramImage = { url: string; width: number }
const maxTextSize = 50_000
const cache = new Map<string, DiagramImage>()
let pending = Promise.resolve()
let nextId = 0

// Mermaid has process-wide configuration. Serialize theme changes with rendering,
// and skip requests from messages that have already left the virtual window.
export function renderDiagram(source: string, light: boolean, signal: AbortSignal) {
  const job = pending.then(async () => {
    signal.throwIfAborted()
    if (source.length > maxTextSize) throw new Error('Diagram too large')
    const theme = light ? 'default' : 'dark'
    const key = theme + '\n' + source
    const cached = cache.get(key)
    if (cached) return cached
    const { default: mermaid } = await import('mermaid')
    signal.throwIfAborted()
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      secure: [...Object.keys(mermaid.mermaidAPI.defaultConfig), 'dompurifyConfig', 'themeCSS', 'htmlLabels'],
      maxTextSize,
      maxEdges: 500,
      htmlLabels: false,
      theme,
      fontFamily: 'Segoe UI, Microsoft YaHei UI, sans-serif',
    })
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none'
    document.body.append(host)
    try {
      const { svg } = await mermaid.render('boardDiagram' + ++nextId, source, host)
      // Mermaid uses percentage widths. Give the lightbox intrinsic dimensions
      // and display the diagram at its original scale in the conversation.
      const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
      if (!(root instanceof SVGSVGElement)) throw new Error('Invalid diagram')
      const { width, height } = root.viewBox.baseVal
      if (width && height) {
        root.style.removeProperty('max-width')
        root.setAttribute('width', String(width * 2))
        root.setAttribute('height', String(height * 2))
      }
      // Keep generated markup and callbacks out of the privileged WebView DOM.
      const url =
        'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root))
      const img = new Image()
      img.src = url
      await img.decode()
      const image = { url, width: width || img.naturalWidth }
      if (url.length < 512_000) {
        if (cache.size >= 24) cache.delete(cache.keys().next().value!)
        cache.set(key, image)
      }
      return image
    } finally {
      host.remove()
    }
  })
  // A syntax error in this block must not prevent the next one from rendering.
  pending = job.then(
    () => undefined,
    () => undefined,
  )
  return job
}
