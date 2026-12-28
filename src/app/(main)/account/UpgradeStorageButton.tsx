'use client'

import { useState, useTransition } from 'react'
import Btn from '@/shared/ui/Btn'
import { startStorageCheckout } from './billingActions'

export default function UpgradeStorageButton({ label = 'Upgrade storage' }: { label?: string }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const onClick = () => {
    setError(null)
    startTransition(async () => {
      const res = await startStorageCheckout()
      if (res.url) {
        window.location.href = res.url
      } else {
        setError(res.error ?? 'Storage upgrades are coming soon')
      }
    })
  }

  return (
    <div className="flex items-center gap-2">
      <Btn size="small" color="bg-accent" onClick={onClick} disabled={pending}>
        {pending ? 'Starting…' : label}
      </Btn>
      {error && <span className="text-xs text-foreground-muted">{error}</span>}
    </div>
  )
}
