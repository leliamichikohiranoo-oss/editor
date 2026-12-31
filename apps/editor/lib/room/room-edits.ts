import {
  type AnyNode,
  type AnyNodeId,
  type AssetInput,
  ItemNode,
  pauseSceneHistory,
  resumeSceneHistory,
  useScene,
} from '@pascal-app/core'
import { createRoom } from '@pascal-app/core/agent-operations'
import { planWallOpening } from '@pascal-app/core/building'
import {
  FLOOR_TOP,
  hangingHeight,
  hangsFromCeiling,
  hungOn,
  moveFloorItem,
  type NodePatch,
  type Opening,
  openFloorSpot,
  openWallSpot,
  type Placed,
  type Room,
  type RoomSize,
  type RoomWall,
  resizeRoom,
  restingHeight,
  roomOutline,
  settleOnFloor,
  settleOnWall,
  sizeOf,
  slideOpening,
  thingsOn,
} from './geometry'
import {
  isLampAsset,
  type Lamp,
  lampPatch,
  lightingPatch,
  NEW_LAMP,
  type RoomLighting,
  readLamp,
  siteOf,
} from './lighting'

const scene = () => useScene.getState()
/** One edit is one step of undo, with the construction Pascal derives from it. */
const step = <T>(run: () => T): T => useScene.transaction(run)

/** Four walls of the given inside size with a door, on the empty scene in the store. */
export function buildStarterRoom(size: RoomSize): void {
  step(() => {
    const level = Object.values(scene().nodes).find((node) => node.type === 'level')
    const site = Object.values(scene().nodes).find((node) => node.type === 'site')
    if (!level) return
    scene().updateNodes([
      { id: level.id, data: { height: size.height + FLOOR_TOP } as Partial<AnyNode> },
      // The room stands on its own, not on a lot.
      ...(site
        ? [{ id: site.id, data: { showGround: false, visible: false } as Partial<AnyNode> }]
        : []),
    ])
    const { changes } = createRoom(
      scene().nodes,
      {
        name: 'Room',
        levelId: level.id,
        polygon: roomOutline(size),
        doors: size.length >= 1.2 ? [{ wallIndex: 3, t: 0.3, width: 0.8, height: 2 }] : [],
      },
      { activeLevelId: level.id },
    )
    scene().applyNodeChanges(changes as Parameters<ReturnType<typeof scene>['applyNodeChanges']>[0])
  })
}

export function applyRoomSize(room: Room, size: RoomSize): void {
  step(() => scene().updateNodes(resizeRoom(scene().nodes, room, size)))
}

const NEW_OPENING = { door: { width: 0.8, height: 2 }, window: { width: 1, height: 1.1 } } as const
const SILL = 0.9

/** Adds a door or window near the middle of the wall; null when the wall has no room for it. */
export function addOpening(kind: 'door' | 'window', room: Room, wall: RoomWall): string | null {
  const width = NEW_OPENING[kind].width
  const height = Math.min(
    NEW_OPENING[kind].height,
    room.height - (kind === 'window' ? SILL : 0) - 0.05,
  )
  const spot = openWallSpot(
    scene().nodes,
    room,
    wall,
    [width, height],
    kind === 'window' ? SILL : 0,
  )
  const u = slideOpening(scene().nodes, wall, { id: 'window_new', width }, spot)
  if (u === null || height < 0.3) return null
  const { node, wallId } = planWallOpening(scene().nodes, {
    kind,
    wallId: wall.id,
    t: u / wall.length,
    width,
    height,
    ...(kind === 'window' ? { sillHeight: SILL } : {}),
    // On a full wall it goes behind what hangs there, for the person to sort out.
    force: true,
  })
  step(() => scene().createNode(node, wallId as AnyNodeId))
  return node.id
}

/** Puts a new thing in the room: on the wall given, or on the floor, clear of what is there. */
export function addItem(asset: AssetInput, room: Room, wall: RoomWall | undefined): string {
  const node = ItemNode.parse({ asset, name: asset.name })
  const size = sizeOf(node)
  const isCeiling = node.asset.attachTo === 'ceiling'
  if (node.asset.attachTo && !isCeiling && wall) {
    // Curtains hang from the top of the wall; everything else at eye level.
    const isCurtain = node.asset.tags?.includes('curtain')
    const v = isCurtain ? room.height : 1.5 - size[1] / 2
    const pose = settleOnWall(room, size, { wall, u: wall.length / 2, v })
    const window = Object.values(scene().nodes).find(
      (other) => other.type === 'window' && other.parentId === wall.id,
    )
    const u =
      isCurtain && window?.type === 'window'
        ? window.position[0]
        : openWallSpot(scene().nodes, room, wall, [size[0], size[1]], pose.v)
    Object.assign(node, hungOn(settleOnWall(room, size, { ...pose, u })))
  } else {
    const pose = settleOnFloor(room, size, {
      ...openFloorSpot(scene().nodes, room, size),
      yaw: 0,
    })
    const y = restingHeight(scene().nodes, room, size, pose, new Set())
    node.position = [pose.x, isCeiling ? hangingHeight(room, size[1]) : y, pose.z]
    node.parentId = room.levelId
  }
  if (isLampAsset(asset)) Object.assign(node, lampPatch(node, NEW_LAMP, size))
  step(() => scene().createNode(node, node.parentId as AnyNodeId))
  return node.id
}

export function removePlaced(id: string): void {
  step(() => scene().deleteNode(id as AnyNodeId))
}

export function renamePlaced(id: string, name: string): void {
  step(() => scene().updateNode(id as AnyNodeId, { name }))
}

export function duplicateItem(room: Room, item: ItemNode): string {
  const { id: _id, children: _children, ...rest } = item
  const node = ItemNode.parse({ ...rest, children: [] })
  const size = sizeOf(item)
  const wall = room.walls.find((candidate) => candidate.id === item.parentId)
  if (wall) {
    const u = item.position[0] + size[0] + 0.1
    Object.assign(node, hungOn(settleOnWall(room, size, { wall, u, v: item.position[1] })))
  } else {
    const pose = settleOnFloor(room, size, {
      x: item.position[0] + 0.3,
      z: item.position[2] + 0.3,
      yaw: item.rotation[1],
    })
    const y = hangsFromCeiling(item, room)
      ? item.position[1]
      : restingHeight(scene().nodes, room, size, pose, new Set())
    node.position = [pose.x, y, pose.z]
  }
  step(() => scene().createNode(node, node.parentId as AnyNodeId))
  return node.id
}

/** Turns a floor item, keeping it inside the walls and what stands on it in place. */
export function turnItem(room: Room, item: ItemNode, yaw: number): void {
  const pose = settleOnFloor(
    room,
    sizeOf(item),
    { x: item.position[0], z: item.position[2], yaw },
    0,
  )
  step(() =>
    scene().updateNodes(
      moveFloorItem(scene().nodes, room, item, pose, thingsOn(scene().nodes, room, item)),
    ),
  )
}

/** Gives a thing its real size, in metres. False when a door or window does not fit its wall. */
export function resizePlaced(
  room: Room,
  node: Placed,
  size: readonly [number, number, number],
): boolean {
  if (node.type !== 'item') return resizeOpening(room, node, size[0], size[1])
  const current = sizeOf(node)
  const ratio = size.map((value, i) => value / current[i]!) as [number, number, number]
  const scale = node.scale.map((value, i) => value * ratio[i]!) as [number, number, number]
  const wall = room.walls.find((candidate) => candidate.id === node.parentId)
  const place: Partial<ItemNode> = wall
    ? hungOn(settleOnWall(room, size, { wall, u: node.position[0], v: node.position[1] }))
    : (() => {
        const pose = settleOnFloor(
          room,
          size,
          { x: node.position[0], z: node.position[2], yaw: node.rotation[1] },
          0,
        )
        const y = hangsFromCeiling(node, room) ? hangingHeight(room, size[1]) : node.position[1]
        return { position: [pose.x, y, pose.z] }
      })()
  const lamp = readLamp(node)
  const light = lamp ? lampPatch(node, lamp, [...size]) : {}
  step(() =>
    scene().updateNodes([
      { id: node.id, data: { scale, ...place, ...light } as Partial<AnyNode> },
      ...thingsOn(scene().nodes, room, node).map((rider) => ({
        id: rider.id,
        data: {
          position: [
            rider.position[0],
            rider.position[1] + size[1] - current[1],
            rider.position[2],
          ],
        } as Partial<AnyNode>,
      })),
    ]),
  )
  return true
}

function resizeOpening(room: Room, node: Opening, width: number, height: number): boolean {
  const wall = room.walls.find((candidate) => candidate.id === node.parentId)
  if (!wall || height > room.height) return false
  const u = slideOpening(scene().nodes, wall, { id: node.id, width }, node.position[0])
  if (u === null) return false
  const bottom = node.type === 'door' ? 0 : node.position[1] - node.height / 2
  const y = Math.min(bottom, room.height - height) + height / 2
  step(() => scene().updateNode(node.id, { width, height, position: [u, y, node.position[2]] }))
  return true
}

export function paintWalls(room: Room, finish: string): void {
  if (!room.zoneId) return
  step(() => scene().updateNode(room.zoneId!, { wallMaterial: finish, wallOverrides: undefined }))
}

export function paintFloor(room: Room, finish: string): void {
  const zone = room.zoneId ? scene().nodes[room.zoneId] : undefined
  if (zone?.type !== 'zone') return
  step(() => scene().updateNode(zone.id, { floor: { ...zone.floor, finish } }))
}

/** What a slider moves, as it was before the finger went down. */
let sliding: NodePatch | null = null

/**
 * Applies an edit. While a slider is still moving (`done` false) the room shows it and no step of
 * undo is made; letting go makes one, from where the slider started.
 */
function applySliding({ id, data }: NodePatch, done: boolean): void {
  if (!done) {
    if (!sliding) {
      const node = scene().nodes[id] as Record<string, unknown> | undefined
      if (!node) return
      const before = Object.fromEntries(Object.keys(data).map((key) => [key, node[key]]))
      sliding = { id, data: before as Partial<AnyNode> }
      pauseSceneHistory(useScene)
    }
    scene().updateNodes([{ id, data }])
    return
  }
  if (sliding) {
    scene().updateNodes([sliding])
    sliding = null
    resumeSceneHistory(useScene)
  }
  step(() => scene().updateNodes([{ id, data }]))
}

export function setLighting(room: Room, lighting: RoomLighting, done = true): void {
  const site = siteOf(room)
  if (site) applySliding({ id: site.id, data: lightingPatch(site, lighting) }, done)
}

export function setLamp(item: ItemNode, lamp: Lamp, done = true): void {
  applySliding({ id: item.id, data: lampPatch(item, lamp, sizeOf(item)) }, done)
}
