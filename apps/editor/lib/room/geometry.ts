import {
  type AnyNode,
  type AnyNodeId,
  type DoorNode,
  getScaledDimensions,
  type ItemNode,
  isLowProfileItemSurface,
  type LevelNode,
  type SiteNode,
  type WallNode,
  type WindowNode,
  type ZoneNode,
} from '@pascal-app/core'

export type SceneNodes = Readonly<Record<string, AnyNode>>
export type Vec3 = [number, number, number]
export type Opening = DoorNode | WindowNode
export type Placed = ItemNode | Opening
export type NodePatch = { id: AnyNodeId; data: Partial<AnyNode> }

/** Top of the floor plate Pascal lays under a room, above the level plane. */
export const FLOOR_TOP = 0.05
export const WALL_THICKNESS = 0.1
export const ROOM_LIMITS = { min: 1, max: 20, minHeight: 1.8, maxHeight: 6 }

const DEFAULT_LEVEL_HEIGHT = 2.5
const EPSILON = 1e-6
/** An item this close to a wall when let go of stands against it. */
export const SNAP_DISTANCE = 0.08
/** Furniture taller than this is not something other things are put on top of. */
const MAX_TABLE_HEIGHT = 1.4

/** The inside of one wall, in the frame its children are positioned in (x along, y up). */
export type RoomWall = {
  id: WallNode['id']
  start: readonly [number, number]
  /** Unit vector from the wall's start to its end. */
  along: readonly [number, number]
  /** Unit vector from the wall into the room. */
  inward: readonly [number, number]
  side: 'front' | 'back'
  length: number
  /** The stretch of the wall seen from inside, between the neighbouring walls' faces. */
  from: number
  to: number
  faceOffset: number
}

export type Room = {
  siteId: SiteNode['id'] | null
  levelId: LevelNode['id']
  zoneId: ZoneNode['id'] | null
  walls: RoomWall[]
  /** Inside faces of the walls. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  width: number
  length: number
  height: number
  /** False for a room shaped in the full editor, whose sizes cannot be typed here. */
  rectangular: boolean
}

const byType = <T extends AnyNode['type']>(nodes: SceneNodes, type: T) =>
  Object.values(nodes).filter((node) => node.type === type) as Extract<AnyNode, { type: T }>[]

const isAxisAligned = (wall: WallNode) =>
  !wall.curveOffset &&
  (Math.abs(wall.start[0] - wall.end[0]) < EPSILON ||
    Math.abs(wall.start[1] - wall.end[1]) < EPSILON)

/** The room the simple editor works on: the largest one on the ground level. */
export function readRoom(nodes: SceneNodes): Room | null {
  const level = byType(nodes, 'level').sort((a, b) => Math.abs(a.level) - Math.abs(b.level))[0]
  if (!level) return null
  const zones = byType(nodes, 'zone').filter(
    (zone) => zone.parentId === level.id && (zone.boundaryWallIds?.length ?? 0) > 0,
  )
  const extent = (zone: ZoneNode) => {
    const xs = zone.polygon.map((point) => point[0])
    const zs = zone.polygon.map((point) => point[1])
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs))
  }
  const zone = zones.sort((a, b) => extent(b) - extent(a))[0]
  if (!zone) return null
  const walls = (zone.boundaryWallIds ?? [])
    .map((id) => nodes[id])
    .filter((node): node is WallNode => node?.type === 'wall')
  if (walls.length === 0) return null

  const xs = zone.polygon.map((point) => point[0])
  const zs = zone.polygon.map((point) => point[1])
  const centre = [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...zs) + Math.max(...zs)) / 2,
  ] as const
  const half = Math.max(...walls.map((wall) => wall.thickness ?? WALL_THICKNESS)) / 2
  const bounds = {
    minX: Math.min(...xs) + half,
    maxX: Math.max(...xs) - half,
    minZ: Math.min(...zs) + half,
    maxZ: Math.max(...zs) - half,
  }
  return {
    siteId: byType(nodes, 'site')[0]?.id ?? null,
    levelId: level.id,
    zoneId: zone.id,
    walls: walls.filter((wall) => !wall.curveOffset).map((wall) => roomWall(wall, centre, half)),
    bounds,
    width: bounds.maxX - bounds.minX,
    length: bounds.maxZ - bounds.minZ,
    height: (level.height ?? DEFAULT_LEVEL_HEIGHT) - FLOOR_TOP,
    rectangular: walls.length === 4 && zone.polygon.length === 4 && walls.every(isAxisAligned),
  }
}

function roomWall(wall: WallNode, centre: readonly [number, number], half: number): RoomWall {
  const dx = wall.end[0] - wall.start[0]
  const dz = wall.end[1] - wall.start[1]
  const length = Math.hypot(dx, dz)
  const along = [dx / length, dz / length] as const
  const left = [-along[1], along[0]] as const
  const facesLeft =
    (centre[0] - wall.start[0]) * left[0] + (centre[1] - wall.start[1]) * left[1] >= 0
  return {
    id: wall.id,
    start: wall.start,
    along,
    inward: facesLeft ? left : [-left[0], -left[1]],
    side: facesLeft ? 'front' : 'back',
    length,
    from: half,
    to: length - half,
    faceOffset: (wall.thickness ?? WALL_THICKNESS) / 2,
  }
}

/** A point `u` along the wall and `v` above the floor, on its inside face. */
export function wallPoint(wall: RoomWall, u: number, v: number, off = 0): Vec3 {
  const depth = wall.faceOffset + off
  return [
    wall.start[0] + wall.along[0] * u + wall.inward[0] * depth,
    FLOOR_TOP + v,
    wall.start[1] + wall.along[1] * u + wall.inward[1] * depth,
  ]
}

export const clamp = (value: number, min: number, max: number) =>
  // Something wider than the space it is in sits in the middle of it.
  min > max ? (min + max) / 2 : Math.min(max, Math.max(min, value))

/** Half the floor an item covers along x and z, turned as it is. */
export function floorHalfExtents(width: number, depth: number, yaw: number): [number, number] {
  const c = Math.abs(Math.cos(yaw))
  const s = Math.abs(Math.sin(yaw))
  return [(width * c + depth * s) / 2, (width * s + depth * c) / 2]
}

export type FloorPose = { x: number; z: number; yaw: number }

/** Keeps an item inside the walls, and against one it was let go of next to. */
export function settleOnFloor(
  room: Room,
  size: readonly [number, number, number],
  pose: FloorPose,
  snap = SNAP_DISTANCE,
): FloorPose {
  const [halfX, halfZ] = floorHalfExtents(size[0], size[2], pose.yaw)
  const { minX, maxX, minZ, maxZ } = room.bounds
  const settle = (value: number, min: number, max: number) => {
    if (min <= max && value - min < snap) return min
    if (min <= max && max - value < snap) return max
    return clamp(value, min, max)
  }
  return {
    x: settle(pose.x, minX + halfX, maxX - halfX),
    z: settle(pose.z, minZ + halfZ, maxZ - halfZ),
    yaw: pose.yaw,
  }
}

const standsOnFloor = (node: AnyNode, room: Room): node is ItemNode =>
  node.type === 'item' && !node.asset.attachTo && node.parentId === room.levelId

export const hangsFromCeiling = (node: ItemNode, room: Room): boolean =>
  node.type === 'item' && node.asset.attachTo === 'ceiling' && node.parentId === room.levelId

/** Where the bottom of a thing this high is when it hangs from the ceiling. */
export const hangingHeight = (room: Pick<Room, 'height'>, height: number): number =>
  FLOOR_TOP + room.height - height

/** Whether a floor point lies on the item, in the item's own turned frame. */
function covers(item: ItemNode, x: number, z: number): boolean {
  const [width, , depth] = getScaledDimensions(item)
  const dx = x - item.position[0]
  const dz = z - item.position[2]
  const c = Math.cos(item.rotation[1])
  const s = Math.sin(item.rotation[1])
  return (
    Math.abs(dx * c - dz * s) <= width / 2 + EPSILON &&
    Math.abs(dx * s + dz * c) <= depth / 2 + EPSILON
  )
}

/** How high the thing lands: on a table or a shelf it fits on, else on the floor (0). */
export function restingHeight(
  nodes: SceneNodes,
  room: Room,
  size: readonly [number, number, number],
  pose: FloorPose,
  ignore: ReadonlySet<string>,
): number {
  let top = 0
  const c = Math.cos(pose.yaw)
  const s = Math.sin(pose.yaw)
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const x = (i! * size[0]) / 2
    const z = (j! * size[2]) / 2
    return [pose.x + x * c + z * s, pose.z - x * s + z * c] as const
  })
  for (const node of Object.values(nodes)) {
    if (ignore.has(node.id) || !standsOnFloor(node, room) || isLowProfileItemSurface(node)) continue
    const surface = node.asset.surface
      ? node.asset.surface.height * node.scale[1]
      : getScaledDimensions(node)[1]
    const height = node.position[1] + surface
    if (height > MAX_TABLE_HEIGHT || height <= top) continue
    if (corners.every(([x, z]) => covers(node, x, z))) top = height
  }
  return top
}

/** What stands on the item, and moves with it. */
export function thingsOn(nodes: SceneNodes, room: Room, item: ItemNode): ItemNode[] {
  if (item.asset.attachTo || isLowProfileItemSurface(item)) return []
  return Object.values(nodes).filter(
    (node): node is ItemNode =>
      node.id !== item.id &&
      standsOnFloor(node, room) &&
      node.position[1] > item.position[1] + EPSILON &&
      covers(item, node.position[0], node.position[2]),
  )
}

/** Turns or moves an item, carrying what stands on it. */
export function moveFloorItem(
  nodes: SceneNodes,
  room: Room,
  item: ItemNode,
  target: FloorPose,
  riders: readonly ItemNode[],
): NodePatch[] {
  const turn = target.yaw - item.rotation[1]
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  const size = getScaledDimensions(item)
  const y = hangsFromCeiling(item, room)
    ? hangingHeight(room, size[1])
    : restingHeight(
        nodes,
        room,
        size,
        target,
        new Set([item.id, ...riders.map((rider) => rider.id)]),
      )
  return [
    {
      id: item.id,
      data: { position: [target.x, y, target.z], rotation: [0, target.yaw, 0] },
    },
    ...riders.map((rider): NodePatch => {
      const dx = rider.position[0] - item.position[0]
      const dz = rider.position[2] - item.position[2]
      return {
        id: rider.id,
        data: {
          position: [
            target.x + dx * c + dz * s,
            y + rider.position[1] - item.position[1],
            target.z - dx * s + dz * c,
          ],
          rotation: [0, rider.rotation[1] + turn, 0],
        },
      }
    }),
  ]
}

export type WallPose = { wall: RoomWall; u: number; v: number }

/** Keeps something hung on a wall inside it. `v` is its bottom edge, above the floor. */
export function settleOnWall(
  room: Room,
  size: readonly [number, number, number],
  { wall, u, v }: WallPose,
): WallPose {
  return {
    wall,
    u: clamp(u, wall.from + size[0] / 2, wall.to - size[0] / 2),
    v: size[1] >= room.height ? 0 : clamp(v, 0, room.height - size[1]),
  }
}

/** The fields that hang an item at a place on a wall. */
export function hungOn({ wall, u, v }: WallPose): Partial<ItemNode> {
  return {
    parentId: wall.id,
    wallId: wall.id,
    wallT: u / wall.length,
    side: wall.side,
    position: [u, v, 0],
    rotation: [0, wall.side === 'front' ? 0 : Math.PI, 0],
  }
}

export const isOpening = (node: AnyNode | undefined): node is Opening =>
  node?.type === 'door' || node?.type === 'window'

/** What the simple editor lets a person pick up. */
export function isPlaced(node: AnyNode | undefined, room: Room): node is Placed {
  if (!node) return false
  if (isOpening(node)) return room.walls.some((wall) => wall.id === node.parentId)
  if (node.type !== 'item') return false
  return node.parentId === room.levelId || room.walls.some((wall) => wall.id === node.parentId)
}

export const placedThings = (nodes: SceneNodes, room: Room): Placed[] =>
  Object.values(nodes).filter((node): node is Placed => isPlaced(node, room))

export function sizeOf(node: Placed): Vec3 {
  return node.type === 'item' ? getScaledDimensions(node) : [node.width, node.height, 0.12]
}

/** Slides a door or window along its wall, never over another one. Null when it does not fit. */
export function slideOpening(
  nodes: SceneNodes,
  wall: RoomWall,
  opening: Pick<Opening, 'id' | 'width'>,
  u: number,
): number | null {
  const half = opening.width / 2
  const gap = 0.05
  const taken = Object.values(nodes)
    .filter((node) => isOpening(node) && node.parentId === wall.id && node.id !== opening.id)
    .map((node) => {
      const other = node as Opening
      return [
        other.position[0] - other.width / 2 - gap - half,
        other.position[0] + other.width / 2 + gap + half,
      ] as const
    })
  const min = wall.from + gap + half
  const max = wall.to - gap - half
  if (min > max) return null
  const free = (value: number) =>
    value >= min - EPSILON &&
    value <= max + EPSILON &&
    taken.every(([a, b]) => value <= a + EPSILON || value >= b - EPSILON)
  const wanted = clamp(u, min, max)
  const candidates = [wanted, min, max, ...taken.flat()].filter(free)
  if (candidates.length === 0) return null
  return candidates.reduce((best, value) =>
    Math.abs(value - wanted) < Math.abs(best - wanted) ? value : best,
  )
}

/** The value nearest to the wanted one that passes, trying every 10 cm to both sides. */
function nearestFree(wanted: number, min: number, max: number, free: (value: number) => boolean) {
  for (let away = 0; away <= max - min; away += 0.1)
    for (const value of [wanted - away, wanted + away])
      if (value >= min - EPSILON && value <= max + EPSILON && free(value)) return value
  return null
}

/** How far along the wall something of this size covers nothing else there; else the middle. */
export function openWallSpot(
  nodes: SceneNodes,
  room: Room,
  wall: RoomWall,
  [width, height]: readonly [number, number],
  bottom: number,
): number {
  const middle = (wall.from + wall.to) / 2
  const others = placedThings(nodes, room)
    .filter((node) => node.parentId === wall.id)
    .map((node) => {
      const [w, h] = sizeOf(node)
      const base = isOpening(node) ? node.position[1] - h / 2 : node.position[1]
      return { u: node.position[0], half: w / 2, base, top: base + h }
    })
    .filter((other) => other.base < bottom + height && other.top > bottom)
  const free = (u: number) =>
    others.every((other) => Math.abs(u - other.u) >= other.half + width / 2 + 0.05)
  return nearestFree(middle, wall.from + width / 2, wall.to - width / 2, free) ?? middle
}

/** Anything this low, like a rug, may lie under furniture. */
const LOW = 0.05

/** Where on the floor something of this size stands clear of the rest; else the middle. */
export function openFloorSpot(
  nodes: SceneNodes,
  room: Room,
  [width, height, depth]: readonly [number, number, number],
): { x: number; z: number } {
  const { minX, maxX, minZ, maxZ } = room.bounds
  const middle = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }
  if (height <= LOW) return middle
  const others = Object.values(nodes).flatMap((node) => {
    if (!standsOnFloor(node, room)) return []
    const [w, h, d] = getScaledDimensions(node)
    if (h <= LOW) return []
    const [halfX, halfZ] = floorHalfExtents(w, d, node.rotation[1])
    return [{ x: node.position[0], z: node.position[2], halfX, halfZ }]
  })
  const free = (x: number, z: number) =>
    others.every(
      (other) =>
        Math.abs(x - other.x) >= other.halfX + width / 2 + 0.05 ||
        Math.abs(z - other.z) >= other.halfZ + depth / 2 + 0.05,
    )
  let best = middle
  let distance = Number.POSITIVE_INFINITY
  for (let z = minZ + depth / 2; z <= maxZ - depth / 2 + EPSILON; z += 0.1) {
    const x = nearestFree(middle.x, minX + width / 2, maxX - width / 2, (value) => free(value, z))
    if (x === null) continue
    const away = Math.hypot(x - middle.x, z - middle.z)
    if (away < distance) [best, distance] = [{ x, z }, away]
  }
  return free(middle.x, middle.z) ? middle : best
}

/** Moves with the wall it is nearest to, so furniture against a wall stays against it. */
const follow = (
  value: number,
  from: readonly [number, number],
  to: readonly [number, number],
): number =>
  value - from[0] <= from[1] - value ? to[0] + (value - from[0]) : to[1] - (from[1] - value)

export type RoomSize = { width: number; length: number; height: number }

/**
 * The edits that give a rectangular room new inside measurements, about its centre, with
 * everything in it kept inside.
 */
export function resizeRoom(nodes: SceneNodes, room: Room, size: RoomSize): NodePatch[] {
  const cx = (room.bounds.minX + room.bounds.maxX) / 2
  const cz = (room.bounds.minZ + room.bounds.maxZ) / 2
  const bounds = {
    minX: cx - size.width / 2,
    maxX: cx + size.width / 2,
    minZ: cz - size.length / 2,
    maxZ: cz + size.length / 2,
  }
  const thickness = room.walls[0]!.faceOffset
  const corner = ([x, z]: readonly [number, number]): [number, number] => [
    x < cx ? bounds.minX - thickness : bounds.maxX + thickness,
    z < cz ? bounds.minZ - thickness : bounds.maxZ + thickness,
  ]
  const patches: NodePatch[] = [
    { id: room.levelId, data: { height: size.height + FLOOR_TOP } as Partial<AnyNode> },
  ]
  const next: Room = { ...room, ...size, bounds }
  const zone = room.zoneId ? (nodes[room.zoneId] as ZoneNode) : null
  if (zone)
    patches.push({
      id: zone.id,
      data: { polygon: zone.polygon.map(corner), seed: [cx, cz] } as Partial<AnyNode>,
    })

  for (const wall of room.walls) {
    const node = nodes[wall.id] as WallNode
    const start = corner(node.start)
    const end = corner(node.end)
    patches.push({ id: wall.id, data: { start, end } })
    const length = Math.hypot(end[0] - start[0], end[1] - start[1])
    const resized: RoomWall = { ...wall, start, length, to: length - wall.from }
    for (const id of node.children) {
      const child = nodes[id]
      if (!isPlaced(child, room)) continue
      const [width, height] = sizeOf(child)
      const u = follow(child.position[0], [0, wall.length], [0, length])
      if (isOpening(child)) {
        patches.push({
          id: child.id,
          data: {
            position: [
              clamp(u, resized.from + width / 2, resized.to - width / 2),
              Math.min(child.position[1], size.height - height / 2),
              child.position[2],
            ],
          },
        })
        continue
      }
      const pose = settleOnWall(next, [width, height, 0], {
        wall: resized,
        u,
        v: child.position[1],
      })
      patches.push({
        id: child.id,
        data: { position: [pose.u, pose.v, child.position[2]], wallT: pose.u / length },
      })
    }
  }

  for (const node of Object.values(nodes)) {
    if (node.type !== 'item') continue
    const hangs = hangsFromCeiling(node, room)
    if (!hangs && !standsOnFloor(node, room)) continue
    const yaw = node.rotation[1]
    const pose = settleOnFloor(
      next,
      getScaledDimensions(node),
      {
        x: follow(
          node.position[0],
          [room.bounds.minX, room.bounds.maxX],
          [bounds.minX, bounds.maxX],
        ),
        z: follow(
          node.position[2],
          [room.bounds.minZ, room.bounds.maxZ],
          [bounds.minZ, bounds.maxZ],
        ),
        yaw,
      },
      0,
    )
    const y = hangs ? hangingHeight(size, sizeOf(node)[1]) : node.position[1]
    patches.push({ id: node.id, data: { position: [pose.x, y, pose.z] } })
  }
  return patches
}

/** The corners, in order, that `createRoom` builds the walls of a new room along. */
export function roomOutline({ width, length }: Pick<RoomSize, 'width' | 'length'>) {
  const x = (width + WALL_THICKNESS) / 2
  const z = (length + WALL_THICKNESS) / 2
  return [
    [-x, -z],
    [x, -z],
    [x, z],
    [-x, z],
  ]
}
