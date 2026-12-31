import { afterEach, describe, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  ItemNode,
  initSpaceDetectionSync,
  initSpatialGridSync,
  SiteNode,
  useScene,
} from '@pascal-app/core'
import { CATALOG_ITEMS } from '@pascal-app/editor/catalog'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  hangingHeight,
  moveFloorItem,
  readRoom,
  resizeRoom,
  restingHeight,
  settleOnFloor,
  slideOpening,
  thingsOn,
} from './geometry'
import { isLampAsset, MOODS, moodPresentation, readLamp, readLighting, siteOf } from './lighting'
import { buildPhotoModel, photoAsset } from './photo-model'
import {
  addItem,
  addOpening,
  applyRoomSize,
  buildStarterRoom,
  resizePlaced,
  setLamp,
  setLighting,
} from './room-edits'
import { formatSize, fromDisplay, parseLength, toDisplay } from './units'

const SIZE = { width: 4, length: 3, height: 2.4 }
let stops: (() => void)[] = []
const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}
async function openRoom() {
  let spaces = {}
  const editor = {
    getState: () => ({
      spaces,
      setSpaces: (next: object) => {
        spaces = next
      },
    }),
  }
  stops = [initSpatialGridSync(), initSpaceDetectionSync(useScene, editor)]
  useScene.getState().clearScene()
  buildStarterRoom(SIZE)
  await settle()
  return readRoom(useScene.getState().nodes)!
}
afterEach(() => {
  for (const stop of stops) stop()
  stops = []
  useScene.getState().unloadScene()
})
const item = (
  id: string,
  dimensions: [number, number, number],
  position: [number, number, number],
) =>
  ItemNode.parse({
    id,
    parentId: 'level',
    position,
    asset: { id, category: 'furniture', name: id, thumbnail: '', src: '/x.glb', dimensions },
  })
const place = (level: string, node: AnyNode) =>
  useScene.getState().createNode(node, level as AnyNodeId)
const count = (type: string) =>
  Object.values(useScene.getState().nodes).filter((node) => node.type === type).length

describe('a room', () => {
  test('puts new things clear of the ones already there', async () => {
    const room = await openRoom()
    const wall = room.walls[0]!
    const asset = (kind: 'furniture' | 'poster', size: [number, number, number]) =>
      photoAsset({ kind, name: kind, src: '/x.glb', thumbnail: '', size })
    const chest = asset('furniture', [1.2, 0.8, 0.45])
    const poster = asset('poster', [0.5, 0.7, 0.02])
    const ids = [
      addItem(chest, room, wall),
      addItem(chest, room, wall),
      addItem(poster, room, wall),
      addItem(poster, room, wall),
      addOpening('window', room, wall)!,
    ]
    const placed = ids.map((id) => {
      const node = useScene.getState().nodes[id as AnyNodeId]!
      return 'position' in node ? (node.position as [number, number, number]) : [0, 0, 0]
    })
    const [a, b, first, second, window] = placed as [number, number, number][]
    expect(Math.abs(a![0] - b![0]) >= 1.2 || Math.abs(a![2] - b![2]) >= 0.45).toBe(true)
    expect(b![1]).toBe(0)
    expect(Math.abs(first![0] - second![0])).toBeGreaterThanOrEqual(0.5)
    for (const other of [first!, second!])
      expect(Math.abs(window![0] - other[0])).toBeGreaterThanOrEqual(0.75)
  })

  test('is built with the typed inside measurements, a floor and a door', async () => {
    const room = await openRoom()
    expect(room.rectangular).toBe(true)
    expect(room.width).toBeCloseTo(4)
    expect(room.length).toBeCloseTo(3)
    expect(room.height).toBeCloseTo(2.4)
    expect(count('wall')).toBe(4)
    expect(count('slab')).toBe(1)
    expect(count('door')).toBe(1)
  })

  test('takes new measurements, keeping furniture against its wall', async () => {
    const room = await openRoom()
    const sofa = item('item_sofa', [2, 0.8, 0.9], [1, 0, room.bounds.minZ + 0.45])
    place(room.levelId, sofa)
    useScene
      .getState()
      .updateNodes(
        resizeRoom(useScene.getState().nodes, room, { width: 5, length: 4.2, height: 2.7 }),
      )
    await settle()
    const next = readRoom(useScene.getState().nodes)!
    expect([next.width, next.length, next.height].map((v) => +v.toFixed(3))).toEqual([5, 4.2, 2.7])
    const moved = useScene.getState().nodes[sofa.id] as ItemNode
    expect(moved.position[2] - next.bounds.minZ).toBeCloseTo(0.45)
    expect(next.bounds.maxX - moved.position[0]).toBeCloseTo(room.bounds.maxX - 1)
    expect([count('wall'), count('slab'), count('zone')]).toEqual([4, 1, 1])
  })

  test('stays one room when it shrinks under what is in it', async () => {
    const room = await openRoom()
    useScene
      .getState()
      .updateNodes(
        resizeRoom(useScene.getState().nodes, room, { width: 1.5, length: 1.2, height: 2 }),
      )
    await settle()
    const next = readRoom(useScene.getState().nodes)!
    expect(next.width).toBeCloseTo(1.5)
    expect([count('wall'), count('door')]).toEqual([4, 1])
  })

  test('adds windows beside each other and says when a wall is full', async () => {
    const room = await openRoom()
    const wall = room.walls.find((w) => w.length > 4 && w.inward[1] > 0)!
    for (let i = 0; i < 3; i++) expect(addOpening('window', room, wall)).not.toBeNull()
    expect(addOpening('window', room, wall)).toBeNull()
    const windows = Object.values(useScene.getState().nodes).filter((n) => n.type === 'window')
    const spans = windows
      .map((w) => [w.position[0] - w.width / 2, w.position[0] + w.width / 2])
      .sort((a, b) => a[0]! - b[0]!)
    for (let i = 1; i < spans.length; i++) expect(spans[i]![0]).toBeGreaterThan(spans[i - 1]![1]!)
    expect(slideOpening(useScene.getState().nodes, wall, { id: 'door_x', width: 9 }, 1)).toBeNull()
  })
})

describe('furniture', () => {
  test('is kept inside the walls and drawn to one nearby', async () => {
    const room = await openRoom()
    const out = settleOnFloor(room, [1, 1, 0.5], { x: 9, z: 0, yaw: 0 })
    expect(out.x).toBeCloseTo(1.5)
    const near = settleOnFloor(room, [1, 1, 0.5], { x: 0, z: -1.2, yaw: 0 })
    expect(near.z).toBeCloseTo(-1.25)
    const turned = settleOnFloor(room, [1, 1, 0.5], { x: 9, z: 0, yaw: Math.PI / 2 })
    expect(turned.x).toBeCloseTo(1.75)
  })

  test('is put on a table it fits on, stays under a rug, and travels with the table', async () => {
    const room = await openRoom()
    const table = item('item_table', [1.2, 0.7, 0.8], [0, 0, 0])
    const rug = item('item_rug', [2, 0.01, 2], [0, 0, 0])
    const lamp = item('item_lamp', [0.2, 0.4, 0.2], [0.4, 0.7, 0.2])
    for (const node of [table, rug, lamp]) place(room.levelId, node)
    const { nodes } = useScene.getState()
    const at = (x: number) =>
      restingHeight(nodes, room, [0.2, 0.4, 0.2], { x, z: 0, yaw: 0 }, new Set([lamp.id]))
    expect(at(0)).toBeCloseTo(0.7)
    expect(at(0.9)).toBe(0)
    const live = nodes[table.id] as ItemNode
    const riders = thingsOn(nodes, room, live)
    expect(riders.map((rider) => rider.id)).toEqual([lamp.id])
    const patches = moveFloorItem(nodes, room, live, { x: 0.5, z: 0, yaw: Math.PI / 2 }, riders)
    const [x, y, z] = (patches[1]!.data as ItemNode).position
    expect([x, y, z].map((v) => +v.toFixed(3))).toEqual([0.7, 0.7, -0.4])
  })
})

describe('a photo', () => {
  const texture = {
    bytes: new Uint8Array([1, 2, 3]),
    mimeType: 'image/png' as const,
    transparent: false,
    colour: [0.5, 0.5, 0.5] as const,
  }
  test('becomes a loadable model one metre each way', async () => {
    for (const kind of ['poster', 'curtain', 'rug', 'furniture'] as const) {
      const glb = buildPhotoModel(kind, texture)
      // The picture is not decoded here: only the container and the mesh are under test.
      const gltf = await new GLTFLoader()
        .register(() => ({ name: 'no-images', loadTexture: () => Promise.resolve(null) }) as never)
        .parseAsync(glb.buffer as ArrayBuffer, '')
      const { Box3 } = await import('three')
      const box = new Box3().setFromObject(gltf.scene)
      expect(box.max.y - box.min.y).toBeCloseTo(1)
      expect(box.max.x - box.min.x).toBeCloseTo(1)
      expect(box.min.z).toBeCloseTo(kind === 'poster' || kind === 'curtain' ? 0 : -0.5)
    }
  })
  test('makes an item of exactly the typed size', () => {
    const node = ItemNode.parse({
      asset: photoAsset({
        kind: 'poster',
        name: 'Poster',
        src: `artifact://${'a'.repeat(64)}`,
        thumbnail: '',
        size: [0.5, 0.7, 0.02],
      }),
    })
    expect(node.asset.dimensions).toEqual([0.5, 0.7, 0.02])
    expect(node.asset.scale).toEqual([0.5, 0.7, 0.02])
    expect(node.asset.attachTo).toBe('wall-side')
  })
})

test('lengths read as they are typed', () => {
  expect(parseLength('80,5', 'cm')).toBeCloseTo(0.805)
  expect(parseLength('-3', 'cm')).toBeNull()
  expect(parseLength('', 'cm')).toBeNull()
  expect(toDisplay(fromDisplay(31.5, 'in'), 'in')).toBe(31.5)
  expect(formatSize([0.5, 0.7], 'cm')).toBe('50 × 70 cm')
})

describe('light', () => {
  const lamp = (id: string) => CATALOG_ITEMS.find((entry) => entry.id === id)!
  const itemOf = (id: string) => useScene.getState().nodes[id as AnyNodeId] as ItemNode
  const effectOf = (id: string) => {
    const effect = itemOf(id).asset.interactive?.effects[0]
    return effect?.kind === 'light' ? effect : undefined
  }

  test('of a mood is saved with the room and drawn with the same lights in each', async () => {
    const room = await openRoom()
    const amber = MOODS.find(({ id }) => id === 'amber')!
    setLighting(room, { mood: amber, exposure: 1.4 })
    expect(readLighting(siteOf(room))).toEqual({ mood: amber, exposure: 1.4 })
    for (const mood of MOODS) {
      const { presentation } = SiteNode.parse({
        presentation: moodPresentation({ mood, exposure: 1 }),
      })
      expect(presentation?.lighting?.lights).toHaveLength(2)
    }
  })

  test('comes on with a new lamp, and follows its glow, range and size', async () => {
    const room = await openRoom()
    expect(isLampAsset(lamp('cactus'))).toBe(false)
    const id = addItem(lamp('floor-lamp'), room, undefined)
    const before = effectOf(id)!
    setLamp(itemOf(id), { on: true, brightness: 1, reach: 6, colour: '#ff0000' })
    const after = effectOf(id)!
    expect(after.intensityRange[1]).toBeGreaterThan(before.intensityRange[1])
    expect([after.distance, after.color]).toEqual([6, '#ff0000'])
    resizePlaced(room, itemOf(id), [0.7, 0.93, 0.69])
    expect(effectOf(id)!.offset[1]).toBeCloseTo(after.offset[1] / 2)
    setLamp(itemOf(id), { ...readLamp(itemOf(id))!, on: false })
    expect(effectOf(id)).toBeUndefined()
    expect(readLamp(itemOf(id))).toMatchObject({ on: false, reach: 6 })
    // The effect a scene stores is one Pascal reads.
    expect(ItemNode.parse(itemOf(id)).metadata).toEqual(itemOf(id).metadata)
  })

  test('from a slider is one step of undo, however far it went', async () => {
    const room = await openRoom()
    const id = addItem(lamp('table-lamp'), room, undefined)
    const steps = () => useScene.temporal.getState().pastStates.length
    const start = steps()
    const set = (brightness: number, done: boolean) =>
      setLamp(itemOf(id), { ...readLamp(itemOf(id))!, brightness }, done)
    for (const value of [0.7, 0.8, 0.9]) set(value, false)
    expect(steps()).toBe(start)
    set(0.9, true)
    expect(steps()).toBe(start + 1)
    useScene.temporal.getState().undo()
    expect(readLamp(itemOf(id))!.brightness).toBe(0.6)
  })

  test('hangs from the ceiling and stays there when the room gets higher', async () => {
    const room = await openRoom()
    const id = addItem(lamp('ceiling-lamp'), room, room.walls[0])
    expect(itemOf(id).position[1]).toBeCloseTo(hangingHeight(room, 0.86))
    applyRoomSize(room, { ...SIZE, height: 3 })
    expect(itemOf(id).position[1]).toBeCloseTo(hangingHeight({ height: 3 }, 0.86))
  })
})
