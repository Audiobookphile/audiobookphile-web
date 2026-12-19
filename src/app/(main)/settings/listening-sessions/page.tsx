import { getUsers } from '@/shared/lib/api'
import { User } from '@/types/api'
import { getListeningSessionsData, getOpenListeningSessionsData } from './actions'
import ListeningSessionsClient from './ListeningSessionsClient'

export const dynamic = 'force-dynamic'

export default async function Page() {
  const [usersResponse, sessionsResponse, openSessionsResponse] = await Promise.all([
    getUsers().catch(() => ({ users: [] })),
    getListeningSessionsData({
      page: 1,
      itemsPerPage: 25,
      sort: 'updatedAt',
      desc: true,
    }).catch(() => ({
      total: 0,
      numPages: 1,
      page: 1,
      itemsPerPage: 25,
      sessions: [],
    })),
    getOpenListeningSessionsData().catch(() => ({
      sessions: [],
      shareSessions: [],
    })),
  ])

  // `getUsers` resolves to `{ users }`, not an array. The old `Array.isArray`
  // branch could never run and the double assertion it guarded hid that.
  const users: User[] = usersResponse?.users ?? []

  return (
    <ListeningSessionsClient
      users={users}
      sessionsResponse={sessionsResponse}
      openSessionsResponse={openSessionsResponse}
    />
  )
}

