'use client'

import { useState, useTransition } from 'react'
import Btn from '@/shared/ui/Btn'
import { openBillingPortal } from './billingActions'

export default function ManageBillingButton({ label = 'Manage subscription' }: { label?: string }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const onClick = () => {
    setError(null)
    startTransition(async () => {
      const res = await openBillingPortal()
      if (res.url) {
        window.location.href = res.url
      } else {
        setError(res.error ?? 'Could not open billing portal')
      }
    })
  }

  return (
    <div className="flex items-center gap-2">
      <Btn size="small" onClick={onClick} disabled={pending}>
        {pending ? 'Opening…' : label}
      </Btn>
      {error && <span className="text-xs text-foreground-muted">{error}</span>}
    </div>
  )
}
