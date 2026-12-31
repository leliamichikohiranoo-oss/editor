'use client'

import {
  pauseSceneHistory,
  resumeSceneHistory,
  type SnapshotCapturePose,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import { type SnapshotCameraData, ThumbnailGenerator } from '@pascal-app/editor'
import {
  InteractiveSystem,
  OutlinerSync,
  SceneEnvironment,
  useViewer,
  Viewer,
} from '@pascal-app/viewer'
import { CameraControls, CameraControlsImpl } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Box3,
  Matrix4,
  type PerspectiveCamera,
  Quaternion,
  Raycaster,
  Vector2,
  Vector3,
} from 'three'
import {
  hungOn,
  isOpening,
  isPlaced,
  moveFloorItem,
  type NodePatch,
  type Placed,
  placedThings,
  type Room,
  type RoomWall,
  readRoom,
  settleOnFloor,
  settleOnWall,
  sizeOf,
  slideOpening,
  thingsOn,
} from '@/lib/room/geometry'
import { moodPresentation, type RoomLighting } from '@/lib/room/lighting'
import {
  corners,
  facingWall,
  pickPlaced,
  pickWall,
  pointOnFloor,
  pointOnWall,
  wallInView,
} from '@/lib/room/picking'

const { ACTION } = CameraControlsImpl
/** A finger that moves less than this between touching and letting go has tapped. */
const TAP_TRAVEL = 9
const FIT_MARGIN = 1.08
const FIELD_OF_VIEW = 30

/** Kept clear around the room, in pixels, for the bars and panels over the picture. */
export type Clear = { top: number; right: number; bottom: number; left: number }
const NOTHING: Clear = { top: 0, right: 0, bottom: 0, left: 0 }

/** Directions from the room to the eye. */
const VIEWS = {
  corner: new Vector3(0.75, 0.72, 1),
  front: new Vector3(0, 0.22, 1),
  above: new Vector3(0, 1, 0.02),
}
export type StageView = keyof typeof VIEWS

export type StageHandle = {
  facingWall: () => RoomWall | undefined
  look: (from: StageView) => void
  /** The whole room from the present side, for a 4:3 picture of it. */
  picturePose: () => SnapshotCapturePose
}

/** The room, floating on the page: turn it, tap a thing to pick it, drag the picked thing. */
export function RoomStage({
  sceneId,
  room,
  handle,
  clear,
  lighting,
  selectedId,
  onSelect,
  onThumbnail,
}: {
  sceneId: string
  room: Room
  handle: RefObject<StageHandle | null>
  clear: Clear
  lighting: RoomLighting
  selectedId: string | null
  onSelect: (id: string | null) => void
  onThumbnail: (blob: Blob, camera: SnapshotCameraData) => void
}) {
  const [ready, setReady] = useState(false)
  const presentation = useMemo(() => moodPresentation(lighting), [lighting])
  const weakGpu = useViewer((state) => state.renderQuality === 'low')
  // Outlines it, without the label Pascal's own selection comes with.
  useEffect(() => {
    useViewer.setState({ externalSelectedIds: selectedId ? [selectedId] : [] })
  }, [selectedId])
  return (
    <>
      <Viewer
        defaultRender={{ shading: 'rendered' }}
        onSceneReadyChange={setReady}
        renderContext="editor"
        sceneReadyKey={sceneId}
        selectionManager="custom"
        maxPixelRatio={weakGpu ? undefined : 1.75}
        presentation={presentation}
        transparent
        daylight={false}
        useBvh={false}
      >
        <SceneEnvironment />
        <InteractiveSystem />
        <ThumbnailGenerator onThumbnailCapture={onThumbnail} />
        <RoomView
          clear={clear}
          handle={handle}
          onSelect={onSelect}
          ready={ready}
          room={room}
          selectedId={selectedId}
        />
        <OutlinerSync />
      </Viewer>
      {!ready && <p className="room-loading">Setting up your room…</p>}
    </>
  )
}

function RoomView({
  room,
  ready,
  clear,
  handle,
  selectedId,
  onSelect,
}: {
  room: Room
  ready: boolean
  clear: Clear
  handle: RefObject<StageHandle | null>
  selectedId: string | null
  onSelect: (id: string | null) => void
}) {
  const controls = useRef<CameraControlsImpl>(null)
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const size = useThree((state) => state.size)
  const { width, length, height } = room
  // Numbers, not the room itself: an edit that leaves its size alone must leave the view alone.
  const { minX, maxX, minZ, maxZ } = room.bounds
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2

  /** Where to stand to see the whole room from this direction, in a picture of this shape. */
  const poseFrom = useCallback(
    (direction: Vector3, picture: { width: number; height: number }, clear: Clear) => {
      const target = new Vector3(cx, height / 2, cz)
      const back = direction.clone().normalize()
      const right = new Vector3(0, 1, 0).cross(back).normalize()
      const up = back.clone().cross(right)
      const usableWidth = picture.width - clear.left - clear.right
      const usableHeight = picture.height - clear.top - clear.bottom
      const screen = Math.tan((FIELD_OF_VIEW * Math.PI) / 360)
      const half = new Vector3(width / 2, height / 2, length / 2)
      const reach =
        FIT_MARGIN *
        Math.max(
          ...corners(new Box3(half.clone().negate(), half)).map((corner) => {
            const point = new Vector3(...corner)
            return (
              point.dot(back) +
              Math.max(
                (Math.abs(point.dot(right)) * picture.height) / (screen * usableWidth),
                (Math.abs(point.dot(up)) * picture.height) / (screen * usableHeight),
              )
            )
          }),
        )
      return { eye: target.clone().addScaledVector(back, reach), target, reach, screen }
    },
    [width, length, height, cx, cz],
  )

  const fit = useCallback(
    (direction: Vector3, animate: boolean) => {
      const control = controls.current
      if (!control || !size.width || !size.height) return
      camera.fov = FIELD_OF_VIEW
      camera.updateProjectionMatrix()
      const { top, right, bottom, left } = clear
      const { eye, target, reach, screen } = poseFrom(direction, size, clear)
      // Any further out or aside and the room is lost from sight.
      control.maxDistance = reach * 1.7
      control.setBoundary(new Box3(new Vector3(minX, 0, minZ), new Vector3(maxX, height, maxZ)))
      const perPixel = (screen * reach) / size.height
      void control.setFocalOffset((right - left) * perPixel, (bottom - top) * perPixel, 0, animate)
      void control.setLookAt(...eye.toArray(), ...target.toArray(), animate)
    },
    [camera, size, clear, poseFrom, minX, maxX, minZ, maxZ, height],
  )

  // Opens on the front corner, then keeps the person's own angle as the room or the space for it
  // changes size.
  const opened = useRef(false)
  useEffect(() => {
    const control = controls.current
    if (!control) return
    const direction = opened.current
      ? control.getPosition(new Vector3()).sub(control.getTarget(new Vector3()))
      : VIEWS.corner
    fit(direction, opened.current)
    if (ready) opened.current = true
  }, [fit, ready])

  const view = useCallback(() => camera.getWorldDirection(new Vector3()), [camera])
  useEffect(() => {
    handle.current = {
      facingWall: () => {
        const current = readRoom(useScene.getState().nodes)
        return current ? facingWall(current, view()) : undefined
      },
      look: (from) => fit(VIEWS[from], true),
      picturePose: () => {
        const { eye, target } = poseFrom(view().negate(), { width: 4, height: 3 }, NOTHING)
        const turn = new Matrix4().lookAt(eye, target, new Vector3(0, 1, 0))
        return {
          position: eye.toArray(),
          quaternion: new Quaternion().setFromRotationMatrix(turn).toArray(),
          fov: FIELD_OF_VIEW,
        }
      },
    }
    return () => {
      handle.current = null
    }
  }, [handle, view, fit, poseFrom])

  // Walls between the camera and the room leave the picture with all that hangs on them.
  useFrame(() => {
    const direction = camera.getWorldDirection(new Vector3())
    const { nodes } = useScene.getState()
    for (const wall of room.walls) {
      const visible = wallInView(wall, direction)
      const node = nodes[wall.id as never] as { children?: string[] } | undefined
      for (const id of [wall.id, ...(node?.children ?? [])]) {
        const object = sceneRegistry.nodes.get(id)
        if (object && object.visible !== visible) object.visible = visible
      }
    }
  })

  useTouch({ view, selectedId, onSelect })

  const touches = useMemo(
    () => ({
      one: ACTION.TOUCH_ROTATE,
      two: ACTION.TOUCH_DOLLY_TRUCK,
      three: ACTION.TOUCH_TRUCK,
    }),
    [],
  )
  const mouseButtons = useMemo(
    () => ({
      left: ACTION.ROTATE,
      middle: ACTION.TRUCK,
      right: ACTION.TRUCK,
      wheel: ACTION.DOLLY,
    }),
    [],
  )
  return (
    <CameraControls
      dollyToCursor
      draggingSmoothTime={0.08}
      makeDefault
      maxPolarAngle={Math.PI / 2 - 0.05}
      minDistance={0.4}
      mouseButtons={mouseButtons}
      ref={controls}
      smoothTime={0.3}
      touches={touches}
    />
  )
}

type Drag = {
  pointerId: number
  /** The things that move, as they were when picked up. */
  before: Placed[]
  room: Room
  /** From the finger to the thing's own position, so it does not jump to the finger. */
  grip: { x: number; y: number; z: number } | { u: number; v: number }
  moved: boolean
}

/**
 * Touches on the picked thing move it; every other touch reaches the camera, and a tap picks. The
 * listeners run before the camera's own, on the element around the canvas.
 */
function useTouch({
  view,
  selectedId,
  onSelect,
}: {
  view: () => Vector3
  selectedId: string | null
  onSelect: (id: string | null) => void
}) {
  const canvas = useThree((state) => state.gl.domElement)
  const camera = useThree((state) => state.camera)
  const latest = useRef({ selectedId, onSelect })
  latest.current = { selectedId, onSelect }

  useEffect(() => {
    const element = canvas.parentElement ?? canvas
    const raycaster = new Raycaster()
    const down = new Map<number, { x: number; y: number; travel: number; shared: boolean }>()
    let drag: Drag | null = null

    const rayAt = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect()
      raycaster.setFromCamera(
        new Vector2(
          ((event.clientX - box.left) / box.width) * 2 - 1,
          1 - ((event.clientY - box.top) / box.height) * 2,
        ),
        camera,
      )
      return raycaster.ray
    }
    const pick = (event: PointerEvent, room: Room) => {
      const direction = view()
      const hidden = new Set<string | null>(
        room.walls.filter((wall) => !wallInView(wall, direction)).map((wall) => wall.id),
      )
      return pickPlaced(
        rayAt(event),
        placedThings(useScene.getState().nodes, room).flatMap((node) => {
          const object = sceneRegistry.nodes.get(node.id)
          return object && !hidden.has(node.parentId) ? [{ node, world: object.matrixWorld }] : []
        }),
      )
    }

    /** Where the picked thing goes for this touch. */
    const patchesFor = (event: PointerEvent, held: Drag): NodePatch[] => {
      const { nodes } = useScene.getState()
      const node = held.before[0]!
      const ray = rayAt(event)
      if ('u' in held.grip) {
        if (isOpening(node)) {
          const wall = held.room.walls.find((candidate) => candidate.id === node.parentId)
          const at = wall && pointOnWall(ray, wall)
          if (!wall || !at) return []
          const u = slideOpening(nodes, wall, node, at.u + held.grip.u)
          if (u === null) return []
          const y =
            node.type === 'door'
              ? node.position[1]
              : Math.min(
                  held.room.height - node.height / 2,
                  Math.max(node.height / 2, at.v + held.grip.v),
                )
          return [{ id: node.id, data: { position: [u, y, node.position[2]] } }]
        }
        const at = pickWall(ray, held.room, view())
        if (!at) return []
        const pose = settleOnWall(held.room, sizeOf(node), {
          wall: at.wall,
          // Walls run left to right or right to left as seen from inside, by their side.
          u: at.u + (at.wall.side === node.side ? held.grip.u : -held.grip.u),
          v: at.v + held.grip.v,
        })
        return [{ id: node.id, data: hungOn(pose) }]
      }
      if (node.type !== 'item') return []
      const at = pointOnFloor(ray, held.grip.y)
      if (!at) return []
      const pose = settleOnFloor(held.room, sizeOf(node), {
        x: at.x + held.grip.x,
        z: at.z + held.grip.z,
        yaw: node.rotation[1],
      })
      return moveFloorItem(nodes, held.room, node, pose, held.before.slice(1) as (typeof node)[])
    }

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      if (drag) {
        event.stopPropagation()
        return
      }
      for (const touch of down.values()) touch.shared = true
      down.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
        travel: 0,
        shared: down.size > 0,
      })
      const { nodes, readOnly } = useScene.getState()
      const room = readRoom(nodes)
      if (!room || readOnly || down.size > 1 || !latest.current.selectedId) return
      const hit = pick(event, room)
      if (!hit || hit.node.id !== latest.current.selectedId || !isPlaced(hit.node, room)) return
      const { node, point } = hit
      const wall = room.walls.find((candidate) => candidate.id === node.parentId)
      const onWall = wall && pointOnWall(raycaster.ray, wall)
      event.stopPropagation()
      element.setPointerCapture(event.pointerId)
      drag = {
        pointerId: event.pointerId,
        before: [node, ...(node.type === 'item' ? thingsOn(nodes, room, node) : [])],
        room,
        grip: onWall
          ? { u: node.position[0] - onWall.u, v: node.position[1] - onWall.v }
          : { x: node.position[0] - point.x, y: point.y, z: node.position[2] - point.z },
        moved: false,
      }
    }
    const onMove = (event: PointerEvent) => {
      const touch = down.get(event.pointerId)
      if (touch)
        touch.travel = Math.max(
          touch.travel,
          Math.hypot(event.clientX - touch.x, event.clientY - touch.y),
        )
      if (!drag || event.pointerId !== drag.pointerId) return
      event.stopPropagation()
      if (!drag.moved) {
        if ((touch?.travel ?? 0) < TAP_TRAVEL) return
        drag.moved = true
        // The way there is not an edit: only where the thing is let go of is.
        pauseSceneHistory(useScene)
      }
      useScene.getState().updateNodes(patchesFor(event, drag))
    }
    const letGo = (keep: boolean) => {
      const held = drag
      drag = null
      if (!held?.moved) return
      const { nodes, updateNodes } = useScene.getState()
      const placeOf = (node: Placed): NodePatch => ({
        id: node.id,
        data: {
          position: node.position,
          rotation: node.rotation,
          parentId: node.parentId,
          ...(node.type === 'item'
            ? { wallId: node.wallId, wallT: node.wallT, side: node.side }
            : {}),
        },
      })
      const after = held.before.flatMap(({ id }) => {
        const node = nodes[id]
        return node && isPlaced(node, held.room) ? [placeOf(node)] : []
      })
      updateNodes(held.before.map(placeOf))
      resumeSceneHistory(useScene)
      if (keep) useScene.transaction(() => updateNodes(after))
    }
    const onUp = (event: PointerEvent) => {
      const touch = down.get(event.pointerId)
      down.delete(event.pointerId)
      if (drag && event.pointerId === drag.pointerId) {
        event.stopPropagation()
        letGo(true)
        return
      }
      if (!touch || touch.shared || touch.travel >= TAP_TRAVEL) return
      const room = readRoom(useScene.getState().nodes)
      if (room) latest.current.onSelect(pick(event, room)?.node.id ?? null)
    }
    const onCancel = (event: PointerEvent) => {
      down.delete(event.pointerId)
      if (drag && event.pointerId === drag.pointerId) letGo(false)
    }

    element.addEventListener('pointerdown', onDown, { capture: true })
    element.addEventListener('pointermove', onMove, { capture: true })
    element.addEventListener('pointerup', onUp, { capture: true })
    element.addEventListener('pointercancel', onCancel, { capture: true })
    return () => {
      letGo(false)
      element.removeEventListener('pointerdown', onDown, { capture: true })
      element.removeEventListener('pointermove', onMove, { capture: true })
      element.removeEventListener('pointerup', onUp, { capture: true })
      element.removeEventListener('pointercancel', onCancel, { capture: true })
    }
  }, [canvas, camera, view])
}
