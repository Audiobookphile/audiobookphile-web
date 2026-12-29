'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'

/**
 * After a Stripe Checkout redirect the storage webhook may land a moment
 * after the page renders, so the meter still shows the free allowance.
 * Refresh the server component once shortly after load, guarded by
 * sessionStorage so a slow webhook can never cause a refresh loop.
 */
export default function BillingSuccessRefresher() {
  const router = useRouter()
  const fired = useRef(false)

  useEffect(() => {
    if (fired.current) return
    fired.current = true
    const key = 'billing-success-refreshed'
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch {
      // Private browsing: refresh once without the guard.
    }
    const timer = setTimeout(() => router.refresh(), 1500)
    return () => clearTimeout(timer)
  }, [router])

  return null
}
