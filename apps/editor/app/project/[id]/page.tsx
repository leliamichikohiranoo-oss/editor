import type { SceneGraph } from '@pascal-app/editor'
import { notFound } from 'next/navigation'
import { RoomEditor } from '@/components/room/room-editor'
import { ROOM_LIMITS, type RoomSize } from '@/lib/room/geometry'
import { getSceneOperations } from '@/lib/scene-store-server'

export const dynamic = 'force-dynamic'

const STARTER: RoomSize = { width: 4, length: 3.5, height: 2.5 }

/** `4,3.5,2.5`: the width, length and height typed for a new room, in metres. */
function starterSize(text: string | undefined): RoomSize {
  const [width, length, height] = (text ?? '').split(',').map(Number)
  const valid = (value: number | undefined, min: number, max: number): value is number =>
    value !== undefined && value >= min && value <= max
  const { min, max, minHeight, maxHeight } = ROOM_LIMITS
  return valid(width, min, max) && valid(length, min, max) && valid(height, minHeight, maxHeight)
    ? { width, length, height }
    : STARTER
}

export default async function RoomPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ size?: string }>
}) {
  const { id } = await params
  const { size } = await searchParams
  const scene = await (await getSceneOperations()).loadStoredScene(id)
  if (!scene) notFound()
  const { graph, ...meta } = scene
  return (
    <RoomEditor initialScene={graph as SceneGraph} meta={meta} starterSize={starterSize(size)} />
  )
}
