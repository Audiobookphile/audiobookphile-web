/**
 * Flexbox `gap` fallback for embedding engines older than Chromium 84
 * (Tesla MCU2 runs ~79, in-car Chromium builds lag). Those engines ignore
 * `gap` on `display:flex` containers, so every Tailwind `gap-*` collapses and
 * the layout loses its spacing.
 *
 * The fix is a runtime rewrite: for each flex container whose computed gap is
 * non-zero, set a margin on its children (idempotent — the same value is
 * written each pass, so re-runs are safe).
 */

type GapStyle = {
  rowGap?: string
  columnGap?: string
  gap?: string
}

function supportsFlexGap(): boolean {
  const probe = document.createElement('div')
  probe.style.display = 'flex'
  probe.style.flexDirection = 'column'
  probe.style.rowGap = '1px'
  probe.appendChild(document.createElement('div'))
  document.body.appendChild(probe)
  const supported = probe.scrollHeight === 1
  document.body.removeChild(probe)
  return supported
}

function isElement(node: Node): node is HTMLElement {
  return node.nodeType === 1
}

function applyGapToElement(el: HTMLElement) {
  const style = window.getComputedStyle(el)
  if (!/flex/.test(style.display)) return

  const s = style as CSSStyleDeclaration & GapStyle
  const rowGap = parseFloat(s.rowGap || s.gap || '0') || 0
  const columnGap = parseFloat(s.columnGap || s.gap || '0') || 0
  const isColumn = /column/.test(style.flexDirection)

  const children = Array.from(el.children).filter(isElement)
  children.forEach((child, index) => {
    const first = index === 0
    if (isColumn) {
      child.style.marginTop = first ? '' : `${rowGap}px`
    } else {
      child.style.marginLeft = first ? '' : `${columnGap}px`
    }
  })
}

let scheduled = false

function sweep(root: ParentNode = document.body) {
  if (!root) return
  if (root instanceof HTMLElement) applyGapToElement(root)
  const elements = root.querySelectorAll<HTMLElement>('*')
  for (let i = 0; i < elements.length; i++) applyGapToElement(elements[i])
}

function scheduleSweep() {
  if (scheduled) return
  scheduled = true
  window.requestAnimationFrame(() => {
    scheduled = false
    try {
      sweep()
    } catch {
      // Never let a compatibility pass break the UI.
    }
  })
}

/**
 * The sweep rewrites inline styles on React-managed nodes, so it must only run
 * after hydration has settled — otherwise React reports a hydration mismatch
 * for the elements it touches. Wait for the load event plus a macrotask, then
 * start observing.
 */
function afterHydration(run: () => void): void {
  const start = () => window.setTimeout(run, 0)
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
}

export function installFlexGapFallback(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  if (typeof document.body === 'undefined') return

  afterHydration(() => {
    try {
      if (supportsFlexGap()) return
    } catch {
      return
    }

    scheduleSweep()

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.addedNodes.length > 0 || mutation.type === 'attributes') {
          scheduleSweep()
          return
        }
      }
    })
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    })

    window.addEventListener('resize', scheduleSweep)
  })
}
