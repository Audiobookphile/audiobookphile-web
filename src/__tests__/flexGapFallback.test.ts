import { describe, expect, it } from 'bun:test'
import { buildFlexGapCss } from '@/shared/lib/flexGapFallback'

// The fallback turns Tailwind gap utilities into sibling margins for engines
// that ignore `gap` on flex containers (Chromium < 84, in-car browsers).
describe('buildFlexGapCss', () => {
  const css = buildFlexGapCss()

  it('covers the row and column variants of gap-*', () => {
    expect(css).toContain(
      '.flex[class~="gap-4"]>*+*,.inline-flex[class~="gap-4"]>*+*{margin-left:calc(var(--spacing) * 4)}',
    )
    expect(css).toContain('.flex-col[class~="gap-4"]>*+*{margin-top:calc(var(--spacing) * 4)}')
  })

  it('covers fractional steps with a dotted class name', () => {
    expect(css).toContain(
      '.flex[class~="gap-0.5"]>*+*,.inline-flex[class~="gap-0.5"]>*+*{margin-left:calc(var(--spacing) * 0.5)}',
    )
  })

  it('covers gap-x and gap-y', () => {
    expect(css).toContain(
      '.flex[class~="gap-x-2"]>*+*, .inline-flex[class~="gap-x-2"]>*+*{margin-left:calc(var(--spacing) * 2)}',
    )
    expect(css).toContain(
      '.flex[class~="gap-y-2"]>*+*, .inline-flex[class~="gap-y-2"]>*+*{margin-top:calc(var(--spacing) * 2)}',
    )
  })

  it('produces no undefined values', () => {
    expect(css).not.toContain('undefined')
    expect(css).not.toContain('NaN')
  })
})
