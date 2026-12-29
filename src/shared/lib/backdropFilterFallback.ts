/**
 * `-webkit-backdrop-filter` fallback for Safari < 18.
 *
 * Tailwind v4 emits the unprefixed property only, so every `backdrop-blur-*`
 * surface renders as a flat box on Safari 16/17. Safari does support the
 * prefixed property, so this pass copies the effective blur from Tailwind's
 * `--tw-backdrop-blur` custom property onto `-webkit-backdrop-filter`.
 *
 * Runs after hydration (see LegacyBrowserShim) so React never sees the DOM
 * change mid-render.
 */

function supportsUnprefixedBackdropFilter(): boolean {
  try {
    return typeof CSS !== 'undefined' && CSS.supports('backdrop-filter', 'blur(1px)')
  } catch {
    return true
  }
}

function applyBackdropPrefix(el: HTMLElement) {
  const blur = window.getComputedStyle(el).getPropertyValue('--tw-backdrop-blur').trim()
  if (!blur) return
  el.style.setProperty('-webkit-backdrop-filter', blur)
}

let scheduled = false

function sweep() {
  try {
    const elements = document.body.querySelectorAll<HTMLElement>('*')
    for (let i = 0; i < elements.length; i++) applyBackdropPrefix(elements[i])
  } catch {
    // Best-effort compatibility pass.
  }
}

function scheduleSweep() {
  if (scheduled) return
  scheduled = true
  window.requestAnimationFrame(() => {
    scheduled = false
    sweep()
  })
}

export function installBackdropFilterFallback(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  if (supportsUnprefixedBackdropFilter()) return

  const start = () => {
    scheduleSweep()
    const observer = new MutationObserver(() => scheduleSweep())
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
    window.addEventListener('resize', scheduleSweep)
  }

  if (document.readyState === 'complete') window.setTimeout(start, 0)
  else window.addEventListener('load', start, { once: true })
}
