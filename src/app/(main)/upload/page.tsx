import { getLibraries, getMyStorage } from '@/shared/lib/api'
import UploadClient from './UploadClient'

export const dynamic = 'force-dynamic'

// See: https://nextjs.org/docs/app/guides/adopting-partial-prefetching

// TODO: Cache Components adoption. Refactor this route so this opt-out can be removed.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components

export default async function UploadPage() {
  let libraries: import('@/types/api').Library[]
  try {
    const response = await getLibraries()
    libraries = response.libraries
  } catch {
    libraries = []
  }
  // Per-user storage usage against the 1 GB free allowance — the upload page
  // is where users hit the paywall, so the meter belongs here too.
  const storage = await getMyStorage()

  return <UploadClient libraries={libraries} storage={storage} />
}
