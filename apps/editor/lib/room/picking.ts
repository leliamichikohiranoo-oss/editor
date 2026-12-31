import type { Matrix4, Ray } from 'three'
import { Box3, Plane, Matrix4 as Transform, Vector3 } from 'three'
import type { Placed, Room, RoomWall, Vec3 } from './geometry'
import { sizeOf, wallPoint } from './geometry'

/** A fingertip is wider than a lamp stem: thin things answer to a touch this far around them. */
const TOUCH_MARGIN = 0.06

/** Where the thing is solid, in its own frame. */
export function solidBox(node: Placed): Box3 {
  const [width, height, depth] = sizeOf(node)
  if (node.type !== 'item')
    return new Box3(
      new Vector3(-width / 2, -height / 2, -depth / 2),
      new Vector3(width / 2, height / 2, depth / 2),
    )
  const hung = node.asset.attachTo === 'wall-side'
  return new Box3(
    new Vector3(-width / 2, 0, hung ? 0 : -depth / 2),
    new Vector3(width / 2, height, hung ? depth : depth / 2),
  )
}

/** The nearest thing under a touch, among those the caller says are in view. */
export function pickPlaced(
  ray: Ray,
  things: Iterable<{ node: Placed; world: Matrix4 }>,
): { node: Placed; point: Vector3 } | null {
  let best: { node: Placed; point: Vector3 } | null = null
  let nearest = Number.POSITIVE_INFINITY
  const inverse = new Transform()
  for (const { node, world } of things) {
    const local = ray.clone().applyMatrix4(inverse.copy(world).invert())
    const exact = solidBox(node)
    const loose = exact.clone().expandByScalar(TOUCH_MARGIN)
    const hit = local.intersectBox(exact, new Vector3()) ?? local.intersectBox(loose, new Vector3())
    if (!hit) continue
    const point = hit.applyMatrix4(world)
    const distance = point.distanceTo(ray.origin)
    if (distance >= nearest) continue
    nearest = distance
    best = { node, point }
  }
  return best
}

export function pointOnFloor(ray: Ray, height: number): Vector3 | null {
  return ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -height), new Vector3())
}

/** The walls between the camera and the room are cut away, and what hangs on them with them. */
export const wallInView = (wall: RoomWall, view: Vector3) =>
  view.x * wall.inward[0] + view.z * wall.inward[1] < 0

/** Where the ray meets the inside of a wall, as distances along it and above the floor. */
export function pointOnWall(ray: Ray, wall: RoomWall): { u: number; v: number } | null {
  const origin = new Vector3(...wallPoint(wall, 0, 0))
  const normal = new Vector3(wall.inward[0], 0, wall.inward[1])
  const hit = ray.intersectPlane(
    new Plane().setFromNormalAndCoplanarPoint(normal, origin),
    new Vector3(),
  )
  if (!hit) return null
  hit.sub(origin)
  return { u: hit.x * wall.along[0] + hit.z * wall.along[1], v: hit.y }
}

/** The visible wall under a touch, or the one it is closest to being on. */
export function pickWall(
  ray: Ray,
  room: Room,
  view: Vector3,
): { wall: RoomWall; u: number; v: number } | null {
  let best: { wall: RoomWall; u: number; v: number } | null = null
  let miss = Number.POSITIVE_INFINITY
  for (const wall of room.walls) {
    if (!wallInView(wall, view)) continue
    const at = pointOnWall(ray, wall)
    if (!at) continue
    const outside = Math.max(wall.from - at.u, at.u - wall.to, -at.v, at.v - room.height, 0)
    if (outside >= miss) continue
    miss = outside
    best = { wall, ...at }
  }
  return best
}

/** The wall a person is looking at most directly. */
export const facingWall = (room: Room, view: Vector3): RoomWall | undefined =>
  [...room.walls].sort(
    (a, b) =>
      view.x * a.inward[0] + view.z * a.inward[1] - (view.x * b.inward[0] + view.z * b.inward[1]),
  )[0]

export const corners = (box: Box3): Vec3[] =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [
    i & 1 ? box.max.x : box.min.x,
    i & 2 ? box.max.y : box.min.y,
    i & 4 ? box.max.z : box.min.z,
  ])
