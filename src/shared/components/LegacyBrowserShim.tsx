'use client'

/**
 * Runtime shims for in-car browsers (Tesla MCU2 runs Chromium ~79, the older
 * MCU1 a WebKit 538 webview) and other long-lived embedded engines.
 *
 * These APIs are used across the app but are missing on those engines, which
 * would otherwise throw during first render (ResizeObserver / randomUUID).
 * Each shim is a no-throw fallback: it never overrides a native implementation
 * and is safe to run on every page.
 */

import { useEffect } from 'react'
import { installFlexGapFallback } from '@/shared/lib/flexGapFallback'
import { installBackdropFilterFallback } from '@/shared/lib/backdropFilterFallback'

type ResizeObserverLike = {
  observe: (target: Element) => void
  unobserve: (target: Element) => void
  disconnect: () => void
}

type IntersectionObserverLike = {
  observe: (target: Element) => void
  unobserve: (target: Element) => void
  disconnect: () => void
}

function installResizeObserver() {
  const w = window as unknown as { ResizeObserver?: unknown }
  if (typeof w.ResizeObserver !== 'undefined') return

  class ResizeObserverShim implements ResizeObserverLike {
    private cb: (entries: { target: Element; contentRect: DOMRectReadOnly }[], observer: unknown) => void
    private targets = new Set<Element>()
    private listener = () => this.notify()

    constructor(cb: (entries: { target: Element; contentRect: DOMRectReadOnly }[], observer: unknown) => void) {
      this.cb = cb
    }

    observe(target: Element) {
      this.targets.add(target)
      window.addEventListener('resize', this.listener)
      this.notify()
    }

    unobserve(target: Element) {
      this.targets.delete(target)
      if (this.targets.size === 0) window.removeEventListener('resize', this.listener)
    }

    disconnect() {
      this.targets.clear()
      window.removeEventListener('resize', this.listener)
    }

    private notify() {
      if (this.targets.size === 0) return
      const entries = Array.from(this.targets).map((target) => ({
        target,
        contentRect: target.getBoundingClientRect(),
      }))
      this.cb(entries, this)
    }
  }

  w.ResizeObserver = ResizeObserverShim
}

function installIntersectionObserver() {
  const w = window as unknown as { IntersectionObserver?: unknown }
  if (typeof w.IntersectionObserver !== 'undefined') return

  class IntersectionObserverShim implements IntersectionObserverLike {
    private cb: (entries: { target: Element; isIntersecting: boolean }[], observer: unknown) => void
    private targets = new Set<Element>()

    constructor(cb: (entries: { target: Element; isIntersecting: boolean }[], observer: unknown) => void) {
      this.cb = cb
    }

    observe(target: Element) {
      this.targets.add(target)
      // Without layout observation, treat everything as visible so content
      // (covers, shelves) still renders instead of waiting forever.
      this.cb([{ target, isIntersecting: true }], this)
    }

    unobserve(target: Element) {
      this.targets.delete(target)
    }

    disconnect() {
      this.targets.clear()
    }
  }

  w.IntersectionObserver = IntersectionObserverShim
}

function installCryptoRandomUUID() {
  const c = typeof crypto !== 'undefined' ? (crypto as Crypto & { randomUUID?: () => string }) : undefined
  if (!c || typeof c.randomUUID === 'function') return

  // getRandomValues is the only randomness source here — never Math.random.
  if (typeof c.getRandomValues !== 'function') return

  ;(c as unknown as { randomUUID: () => string }).randomUUID = function randomUUID(): string {
    const bytes = new Uint8Array(16)
    c.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }
}

export default function LegacyBrowserShim() {
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      installResizeObserver()
      installIntersectionObserver()
      installCryptoRandomUUID()
      installFlexGapFallback()
      installBackdropFilterFallback()
    } catch {
      // Shims are best-effort; never break the app for a missing API.
    }
  }, [])

  return null
}
