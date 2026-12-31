import type { AssetInput } from '@pascal-app/core'

/** How a photographed thing is stood in the room. */
export type PhotoKind = 'poster' | 'curtain' | 'rug' | 'furniture'

export const PHOTO_ITEM_TAG = 'my-photo'
/** A sheet thinner than this fights the wall or floor behind it for the same pixels. */
export const FLAT_DEPTH: Record<Exclude<PhotoKind, 'furniture'>, number> = {
  poster: 0.02,
  curtain: 0.05,
  rug: 0.01,
}

type PhotoTexture = {
  bytes: Uint8Array
  mimeType: 'image/png' | 'image/jpeg'
  /** The picture has see-through parts, which stay see-through on a flat thing. */
  transparent: boolean
  /** sRGB, 0–1: the faces the picture is not on. */
  colour: readonly [number, number, number]
}

type Face = { corners: readonly (readonly [number, number, number])[]; normal: readonly number[] }

/** One metre each way, standing on y = 0, from the wall (z = 0) or about the centre. */
function unitFaces(centred: boolean) {
  const back = centred ? -0.5 : 0
  const front = centred ? 0.5 : 1
  // Corners run bottom left, bottom right, top right, top left as seen from outside.
  const faces = {
    front: {
      corners: [
        [-0.5, 0, front],
        [0.5, 0, front],
        [0.5, 1, front],
        [-0.5, 1, front],
      ],
      normal: [0, 0, 1],
    },
    back: {
      corners: [
        [0.5, 0, back],
        [-0.5, 0, back],
        [-0.5, 1, back],
        [0.5, 1, back],
      ],
      normal: [0, 0, -1],
    },
    right: {
      corners: [
        [0.5, 0, front],
        [0.5, 0, back],
        [0.5, 1, back],
        [0.5, 1, front],
      ],
      normal: [1, 0, 0],
    },
    left: {
      corners: [
        [-0.5, 0, back],
        [-0.5, 0, front],
        [-0.5, 1, front],
        [-0.5, 1, back],
      ],
      normal: [-1, 0, 0],
    },
    top: {
      corners: [
        [-0.5, 1, front],
        [0.5, 1, front],
        [0.5, 1, back],
        [-0.5, 1, back],
      ],
      normal: [0, 1, 0],
    },
    bottom: {
      corners: [
        [-0.5, 0, back],
        [0.5, 0, back],
        [0.5, 0, front],
        [-0.5, 0, front],
      ],
      normal: [0, -1, 0],
    },
  } satisfies Record<string, Face>
  return faces
}

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4

/**
 * A GLB one metre each way with the picture on the face it belongs on. The item that uses it
 * scales it to the real size, so changing a size never makes a new file.
 */
export function buildPhotoModel(kind: PhotoKind, texture: PhotoTexture): Uint8Array {
  const { front, top, ...rest } = unitFaces(kind === 'furniture' || kind === 'rug')
  const pictured = kind === 'rug' ? top : front
  // A see-through picture has no sides: they would draw the frame it was cut out of.
  const sides =
    texture.transparent && kind !== 'furniture'
      ? []
      : [kind === 'rug' ? front : top, ...Object.values(rest)]

  const chunks: Uint8Array[] = []
  const bufferViews: Record<string, number>[] = []
  const accessors: Record<string, unknown>[] = []
  let offset = 0
  const addView = (bytes: Uint8Array, target?: number) => {
    const padding = (4 - (bytes.byteLength % 4)) % 4
    chunks.push(bytes, new Uint8Array(padding))
    bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: bytes.byteLength,
      ...(target ? { target } : {}),
    })
    offset += bytes.byteLength + padding
    return bufferViews.length - 1
  }
  const addFloats = (values: number[], type: 'VEC2' | 'VEC3', bounds = false) => {
    const width = type === 'VEC3' ? 3 : 2
    const axis = (index: number) => values.filter((_, i) => i % width === index)
    accessors.push({
      bufferView: addView(new Uint8Array(new Float32Array(values).buffer), 34962),
      componentType: 5126,
      count: values.length / width,
      type,
      ...(bounds
        ? {
            min: [0, 1, 2].map((i) => Math.min(...axis(i))),
            max: [0, 1, 2].map((i) => Math.max(...axis(i))),
          }
        : {}),
    })
    return accessors.length - 1
  }
  const addPrimitive = (faces: Face[], material: number) => {
    const attributes = {
      POSITION: addFloats(
        faces.flatMap((face) => face.corners.flat()),
        'VEC3',
        true,
      ),
      NORMAL: addFloats(
        faces.flatMap((face) => face.corners.flatMap(() => face.normal)),
        'VEC3',
      ),
      TEXCOORD_0: addFloats(
        faces.flatMap(() => [0, 1, 1, 1, 1, 0, 0, 0]),
        'VEC2',
      ),
    }
    const indices = faces.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner))
    accessors.push({
      bufferView: addView(new Uint8Array(new Uint16Array(indices).buffer), 34963),
      componentType: 5123,
      count: indices.length,
      type: 'SCALAR',
    })
    return { attributes, indices: accessors.length - 1, material }
  }

  const primitives = [addPrimitive([pictured], 0)]
  if (sides.length) primitives.push(addPrimitive(sides, 1))
  const image = addView(texture.bytes)
  const json = {
    asset: { version: '2.0', generator: 'room-designer' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'photo' }],
    meshes: [{ primitives }],
    materials: [
      {
        name: 'picture',
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          metallicFactor: 0,
          roughnessFactor: 0.9,
        },
        ...(texture.transparent && kind !== 'furniture'
          ? { alphaMode: 'MASK', alphaCutoff: 0.5, doubleSided: true }
          : {}),
      },
      {
        name: 'sides',
        pbrMetallicRoughness: {
          baseColorFactor: [...texture.colour.map(linear), 1],
          metallicFactor: 0,
          roughnessFactor: 0.9,
        },
      },
    ],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    images: [{ bufferView: image, mimeType: texture.mimeType }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  }
  return packGlb(json, chunks, offset)
}

function packGlb(json: unknown, chunks: readonly Uint8Array[], binaryLength: number): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const textLength = Math.ceil(text.byteLength / 4) * 4
  const total = 12 + 8 + textLength + 8 + binaryLength
  const bytes = new Uint8Array(total)
  const view = new DataView(bytes.buffer)
  const words = [0x46546c67, 2, total, textLength, 0x4e4f534a]
  for (const [i, word] of words.entries()) view.setUint32(i * 4, word, true)
  bytes.fill(0x20, 20, 20 + textLength)
  bytes.set(text, 20)
  view.setUint32(20 + textLength, binaryLength, true)
  view.setUint32(24 + textLength, 0x004e4942, true)
  let at = 28 + textLength
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}

/** The catalog entry for a photographed thing of a real size, in metres. */
export function photoAsset(input: {
  kind: PhotoKind
  name: string
  src: string
  thumbnail: string
  size: readonly [number, number, number]
}): AssetInput {
  const size: [number, number, number] = [...input.size]
  const hung = input.kind === 'poster' || input.kind === 'curtain'
  return {
    id: `photo-${input.src.slice(-12)}`,
    category: 'furniture',
    name: input.name,
    thumbnail: input.thumbnail,
    source: 'mine',
    src: input.src,
    dimensions: size,
    scale: size,
    tags: [PHOTO_ITEM_TAG, input.kind],
    ...(hung ? { attachTo: 'wall-side' as const } : {}),
  }
}
