import type { PhotoKind } from './photo-model'

/** Enough to stay sharp close up, small enough to load quickly on an iPad. */
const MAX_EDGE = 1600
/** Below the 4.5 MB a free host accepts in one upload, with room for the mesh around it. */
const MAX_BYTES = 3_500_000
const THUMBNAIL_EDGE = 128
/** How different a pixel must be from the backdrop to belong to the thing. */
const BACKDROP_TOLERANCE = 26

type Box = { x: number; y: number; width: number; height: number }
export type Pixels = { data: Uint8ClampedArray; width: number; height: number }

/**
 * The part of the picture the thing is in: without see-through edges, and without a plain
 * backdrop when all four corners show one. The whole picture when there is nothing to cut.
 */
export function subjectBox({ data, width, height }: Pixels): Box {
  const at = (x: number, y: number) => (y * width + x) * 4
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)]
  const seeThrough = corners.some((i) => data[i + 3]! < 16)
  const differs = (i: number, from: number) =>
    Math.max(
      Math.abs(data[i]! - data[from]!),
      Math.abs(data[i + 1]! - data[from + 1]!),
      Math.abs(data[i + 2]! - data[from + 2]!),
    ) > BACKDROP_TOLERANCE
  const whole = { x: 0, y: 0, width, height }
  if (!seeThrough && corners.some((corner) => differs(corner, corners[0]!))) return whole

  let left = width
  let right = -1
  let top = height
  let bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = at(x, y)
      if (seeThrough ? data[i + 3]! < 16 : !differs(i, corners[0]!)) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  }
  if (right < left) return whole
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

export function averageColour({ data }: Pixels): [number, number, number] {
  const sum = [0, 0, 0]
  let weight = 0
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]!
    for (let c = 0; c < 3; c++) sum[c]! += data[i + c]! * alpha
    weight += alpha
  }
  return weight === 0
    ? [0.8, 0.8, 0.8]
    : (sum.map((value) => value / weight / 255) as [number, number, number])
}

const hasSeeThrough = ({ data }: Pixels) => {
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) return true
  return false
}

function draw(source: CanvasImageSource, box: Box, scale: number, backdrop?: string) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(box.width * scale))
  canvas.height = Math.max(1, Math.round(box.height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('This browser cannot read pictures.')
  if (backdrop) {
    context.fillStyle = backdrop
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, canvas.width, canvas.height)
  return { canvas, pixels: () => context.getImageData(0, 0, canvas.width, canvas.height) }
}

const toBytes = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Uint8Array>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject)
          : reject(new Error('This picture could not be saved.')),
      type,
      0.88,
    ),
  )

export type Photo = {
  image: HTMLImageElement
  /** The thing itself, in the picture's own pixels. */
  subject: Box
  previewUrl: string
}

/** Opens a chosen file. The caller revokes `previewUrl` when it is done with the photo. */
export async function openPhoto(file: File): Promise<Photo> {
  const previewUrl = URL.createObjectURL(file)
  const image = new Image()
  image.src = previewUrl
  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(previewUrl)
    throw new Error('That file is not a picture this browser can open. Try a PNG or JPEG.')
  }
  const whole = { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight }
  const scale = Math.min(1, 800 / Math.max(whole.width, whole.height))
  const small = subjectBox(draw(image, whole, scale).pixels())
  const x = Math.floor(small.x / scale)
  const y = Math.floor(small.y / scale)
  return {
    image,
    previewUrl,
    subject: {
      x,
      y,
      width: Math.min(whole.width - x, Math.ceil(small.width / scale)),
      height: Math.min(whole.height - y, Math.ceil(small.height / scale)),
    },
  }
}

export const photoBox = (photo: Photo, cropped: boolean): Box =>
  cropped
    ? photo.subject
    : { x: 0, y: 0, width: photo.image.naturalWidth, height: photo.image.naturalHeight }

/** The picture ready to go on a model, plus a tiny one for lists. */
export async function preparePhoto(photo: Photo, kind: PhotoKind, cropped: boolean) {
  const box = photoBox(photo, cropped)
  let scale = Math.min(1, MAX_EDGE / Math.max(box.width, box.height))
  const first = draw(photo.image, box, scale).pixels()
  const colour = averageColour(first)
  const transparent = hasSeeThrough(first)
  const css = `rgb(${colour.map((value) => Math.round(value * 255)).join(' ')})`
  // A box has no see-through sides, so what shows around the thing takes its colour.
  const backdrop = transparent && kind === 'furniture' ? css : undefined
  const mimeType = transparent && !backdrop ? ('image/png' as const) : ('image/jpeg' as const)
  let bytes = await toBytes(draw(photo.image, box, scale, backdrop).canvas, mimeType)
  while (bytes.byteLength > MAX_BYTES) {
    scale *= 0.75
    bytes = await toBytes(draw(photo.image, box, scale, backdrop).canvas, mimeType)
  }
  const small = draw(photo.image, box, THUMBNAIL_EDGE / Math.max(box.width, box.height)).canvas
  return {
    texture: { bytes, mimeType, transparent, colour },
    thumbnail: small.toDataURL('image/webp', 0.8),
  }
}
