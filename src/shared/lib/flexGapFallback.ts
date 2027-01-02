/**
 * Flexbox `gap` fallback for engines older than Chromium 84 (Tesla MCU2 runs
 * ~79, in-car Chromium builds lag). Those engines ignore `gap` on
 * `display:flex` containers, so every Tailwind `gap-*` collapses and the layout
 * loses its spacing.
 *
 * Implemented purely as CSS through a constructable stylesheet
 * (`document.adoptedStyleSheets`) — no DOM nodes are added or attributes
 * rewritten, so React hydration can never see the change.
 */

/** Tailwind spacing steps that appear as gap utilities in this app. */
const SPACING_STEPS = [
  0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 20, 24,
]

export function buildFlexGapCss(): string {
  const rules: string[] = []
  for (const step of SPACING_STEPS) {
    const value = `calc(var(--spacing) * ${step})`
    // row direction (default): horizontal margin between siblings
    rules.push(
      `.flex[class~="gap-${step}"]>*+*,.inline-flex[class~="gap-${step}"]>*+*{margin-left:${value}}`,
    )
    rules.push(
      `.flex-col[class~="gap-${step}"]>*+*{margin-top:${value}}`,
    )
    rules.push(
      `.flex[class~="gap-x-${step}"]>*+*, .inline-flex[class~="gap-x-${step}"]>*+*{margin-left:${value}}`,
    )
    rules.push(
      `.flex[class~="gap-y-${step}"]>*+*, .inline-flex[class~="gap-y-${step}"]>*+*{margin-top:${value}}`,
    )
  }
  return rules.join('')
}

function supportsFlexGap(): boolean {
  const probe = document.createElement('div')
  probe.style.display = 'flex'
  probe.style.flexDirection = 'column'
  probe.style.rowGap = '1px'
  // Two children are required so rowGap actually adds 1px of vertical space.
  probe.appendChild(document.createElement('div'))
  probe.appendChild(document.createElement('div'))
  document.body.appendChild(probe)
  const supported = probe.scrollHeight === 1
  document.body.removeChild(probe)
  return supported
}

export function installFlexGapFallback(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  try {
    if (supportsFlexGap()) return
    const css = buildFlexGapCss()
    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in document) {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(css)
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
      return
    }
    // Older WebKit (e.g. Tesla MCU1 WebKit 538) lacks constructable stylesheets.
    // Append a single <style> element to <head> without mutating React-managed DOM.
    if (document.head && !document.getElementById('abp-flex-gap-fallback')) {
      const style = document.createElement('style')
      style.id = 'abp-flex-gap-fallback'
      style.textContent = css
      document.head.appendChild(style)
    }
  } catch {
    // Constructable stylesheets are optional; skip on engines without them.
  }
}
