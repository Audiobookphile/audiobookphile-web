'use server'

import { apiRequest } from '@/shared/lib/api/client'

export interface StartCheckoutResult {
  url?: string
  error?: string
}

/** Server action: create a Stripe Checkout session for the paid storage plan. */
export async function startStorageCheckout(): Promise<StartCheckoutResult> {
  try {
    const res = await apiRequest<{ url?: string; error?: string }>('/api/billing/checkout', { method: 'POST' })
    if (res?.url) return { url: res.url }
    return { error: res?.error ?? 'Billing is not configured' }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Could not start checkout' }
  }
}

/** Server action: open the Stripe Billing Portal to manage or cancel the plan. */
export async function openBillingPortal(): Promise<StartCheckoutResult> {
  try {
    const res = await apiRequest<{ url?: string; error?: string }>('/api/billing/portal', { method: 'POST' })
    if (res?.url) return { url: res.url }
    return { error: res?.error ?? 'No active subscription' }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Could not open billing portal' }
  }
}
