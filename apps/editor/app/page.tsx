import { Settings } from 'lucide-react'
import Link from 'next/link'
import { NewRoomButton } from '@/components/room/new-room'
import { RoomCard, type RoomSummary } from '@/components/room/room-card'
import { StorageProblem } from '@/components/room/storage-problem'
import { getSceneOperations } from '@/lib/scene-store-server'
import { sceneThumbnailUrl } from '@/lib/scene-thumbnails'
import '@/components/room/room.css'

export const dynamic = 'force-dynamic'

const COLOURS = ['yellow', 'purple', 'green', 'orange', 'sky', 'pink'] as const
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })

async function fetchRooms(): Promise<RoomSummary[]> {
  const scenes = await (await getSceneOperations()).listScenes({ limit: 50 })
  return Promise.all(
    scenes.map(async ({ id, name, version, thumbnailUrl, updatedAt }) => ({
      id,
      name,
      version,
      thumbnailUrl: thumbnailUrl ?? (await sceneThumbnailUrl(id)),
      updatedLabel: dateFormat.format(new Date(updatedAt)),
    })),
  )
}

export default async function HomePage() {
  let rooms: RoomSummary[]
  try {
    rooms = await fetchRooms()
  } catch (error) {
    console.error('[rooms] storage failed', error)
    return <StorageProblem error={error} />
  }
  return (
    <div className="room-ui room-page">
      <header className="room-page-head">
        <h1>My rooms</h1>
        <div className="row">
          <NewRoomButton />
          <Link aria-label="Settings" className="icon-button filled" href="/settings">
            <Settings aria-hidden size={20} />
          </Link>
        </div>
      </header>
      <main>
        {rooms.length === 0 ? (
          <p className="note">Nothing here yet. Tap New room and type how big your real room is.</p>
        ) : (
          <ul className="room-list">
            {rooms.map((room, index) => (
              <RoomCard colour={COLOURS[index % COLOURS.length]!} key={room.id} room={room} />
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}
