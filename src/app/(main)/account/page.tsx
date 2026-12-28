import { cookies } from 'next/headers'
import MobileConnectCard from '@/features/auth/components/MobileConnectCard'
import { getCurrentUser, getMyStorage } from '@/shared/lib/api'
import { getTypeSafeTranslations } from '@/shared/lib/getTypeSafeTranslations'
import { getTheme } from '@/shared/lib/theme'
import Btn from '@/shared/ui/Btn'
import TextInput from '@/shared/ui/TextInput'
import DeleteAccountBtn from './DeleteAccountBtn'
import UpgradeStorageButton from './UpgradeStorageButton'
import ManageBillingButton from './ManageBillingButton'
import LogoutBtn from './LogoutBtn'
import ThemeSelector from './ThemeSelector'
import UserLanguageSelector from './UserLanguageSelector'

export const dynamic = 'force-dynamic'

// See: https://nextjs.org/docs/app/guides/adopting-partial-prefetching

// TODO: Cache Components adoption. Refactor this route so this opt-out can be removed.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components

export default async function AccountPage({ searchParams }: { searchParams?: Promise<{ billing?: string }> }) {
  const billingResult = (await searchParams)?.billing
  let currentUser
  try {
    currentUser = await getCurrentUser()
  } catch {
    return null
  }

  const t = await getTypeSafeTranslations()

  // Get current language from cookies (userLanguage takes precedence over language)
  const cookieStore = await cookies()
  const currentLanguage = cookieStore.get('userLanguage')?.value || cookieStore.get('language')?.value || 'en-us'

  // Get current theme
  const currentTheme = await getTheme()

  if (!currentUser?.user) {
    return null
  }

  const user = currentUser.user
  const storage = await getMyStorage()

  const formatBytes = (bytes: number) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    let value = bytes
    let i = 0
    while (value >= 1024 && i < units.length - 1) {
      value /= 1024
      i++
    }
    return `${value.toFixed(value >= 10 || i === 0 ? 0 : 1)} ${units[i]}`
  }

  return (
    <div className="mx-auto w-full max-w-xl p-8">
      <h1 className="text-xl">{t('HeaderAccount')}</h1>

      <div className="mt-8 flex flex-col items-start gap-4">
        <div className="flex w-full items-center gap-2">
          <div className="flex-2">
            <TextInput value={user.username ?? ''} label={t('LabelUsername')} readOnly />
          </div>
          <div className="flex-1">
            <TextInput value={user.type} label={t('LabelAccountType')} readOnly />
          </div>
        </div>
        <div className="w-full">
          <UserLanguageSelector value={currentLanguage} label={t('LabelLanguage')} />
        </div>
        <div className="w-full">
          <ThemeSelector value={currentTheme} label={t('LabelTheme')} />
        </div>
        {billingResult === 'success' && (
          <p className="w-full text-xs text-green-500">
            Payment received — your storage upgrade is active. It may take a moment to appear.
          </p>
        )}
        {billingResult === 'cancel' && (
          <p className="w-full text-xs text-foreground-muted">Checkout cancelled — your plan is unchanged.</p>
        )}
        {storage && (
          <div className="w-full">
            <div className="mb-1 flex items-center justify-between text-xs text-foreground-muted">
              <span>Storage ({storage.quotaBytes > 1024 * 1024 * 1024 ? 'Pro' : 'Free'})</span>
              <span>
                {formatBytes(storage.usedBytes)} of {formatBytes(storage.quotaBytes)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-border">
              <div
                className={`h-full rounded-full ${storage.isOver ? 'bg-red-500' : storage.usedRatio > 0.8 ? 'bg-amber-500' : 'bg-accent'}`}
                style={{ width: `${Math.round(Math.min(1, storage.usedRatio) * 100)}%` }}
              />
            </div>
            {storage.isOver && (
              <p className="mt-1 text-xs text-red-500">
                Free storage is full — uploads are blocked until you upgrade.
              </p>
            )}
            <div className="mt-2">
              {storage.quotaBytes > 1024 * 1024 * 1024 ? (
                <ManageBillingButton />
              ) : (
                <UpgradeStorageButton label={storage.isOver ? 'Upgrade to unlock uploads' : 'Upgrade storage'} />
              )}
            </div>
            {storage.quotaBytes <= 1024 * 1024 * 1024 && !storage.isOver && (
              <p className="mt-1 text-xs text-foreground-muted">Free plan includes 1 GB of storage.</p>
            )}
          </div>
        )}
        <div className="w-full pt-2">
          <MobileConnectCard />
        </div>
        <div className="h-px w-full bg-border" />
        <div className="flex w-full items-center justify-between">
          <Btn to="/account/change-password">{t('LabelChangePassword')}</Btn>
          <div className="flex items-center gap-3">
            <DeleteAccountBtn userId={user.id} />
            <LogoutBtn />
          </div>
        </div>
      </div>
    </div>
  )
}
