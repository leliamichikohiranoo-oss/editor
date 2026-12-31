'use client'

import {
  getArtifactStore,
  type ItemNode,
  MATERIAL_CATALOG,
  sha256Hex,
  toLibraryMaterialRef,
  useScene,
} from '@pascal-app/core'
import { CATALOG_ITEMS, type CatalogItem } from '@pascal-app/editor/catalog'
import { resolveCdnUrl } from '@pascal-app/viewer'
import {
  Blinds,
  DoorOpen,
  Frame,
  ImagePlus,
  type LucideIcon,
  PanelTop,
  RectangleHorizontal,
  SlidersHorizontal,
  Sofa,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { ROOM_LIMITS, type Room, type RoomSize, type RoomWall } from '@/lib/room/geometry'
import {
  EXPOSURE,
  isLampAsset,
  LAMP_REACH,
  type Lamp,
  MOODS,
  moodSwatch,
  NEW_LAMP,
  type RoomLighting,
  readLamp,
  readLighting,
} from '@/lib/room/lighting'
import { openPhoto, type Photo, photoBox, preparePhoto } from '@/lib/room/photo-image'
import { buildPhotoModel, FLAT_DEPTH, type PhotoKind, photoAsset } from '@/lib/room/photo-model'
import {
  addItem,
  addOpening,
  applyRoomSize,
  paintFloor,
  paintWalls,
  setLamp,
  setLighting,
} from '@/lib/room/room-edits'
import { formatArea, formatSize, type LengthUnit, toDisplay } from '@/lib/room/units'
import { type CardColour, Fold, LengthCard, Segments, Slider, Switch } from './controls'
import type { StageView } from './stage'

type PanelProps = {
  room: Room
  unit: LengthUnit
  /** The wall facing the camera, where new things on walls go. */
  facingWall: () => RoomWall | undefined
  onAdded: (id: string) => void
  onMessage: (message: string) => void
}

export function RoomPanel({
  room,
  unit,
  onUnitChange,
  onLook,
  fullEditor,
}: {
  room: Room
  unit: LengthUnit
  onUnitChange: (unit: LengthUnit) => void
  onLook: (from: StageView) => void
  fullEditor: string
}) {
  const zone = useScene((state) => (room.zoneId ? state.nodes[room.zoneId] : undefined))
  const site = useScene((state) => (room.siteId ? state.nodes[room.siteId] : undefined))
  const { width, length, height } = room
  const resize = (change: Partial<RoomSize>) =>
    applyRoomSize(room, { width, length, height, ...change })
  const walls = zone?.type === 'zone' ? zone.wallMaterial : undefined
  const floor = zone?.type === 'zone' ? zone.floor?.finish : undefined
  const floorKind = FLOORS.find(({ ref }) => ref === floor)
  return (
    <>
      {site && <LightingSettings lighting={readLighting(site)} room={room} />}
      <Fold label="Camera">
        <div className="row">
          {LOOKS.map(({ value, label }) => (
            <button
              className="button light small"
              key={value}
              onClick={() => onLook(value)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      </Fold>
      <Fold label="Size" value={formatSize([width, length], unit)}>
        <Segments
          label="Units"
          onChange={onUnitChange}
          options={[
            { value: 'cm', label: 'cm' },
            { value: 'in', label: 'inches' },
          ]}
          value={unit}
        />
        <div className="stats">
          <LengthCard
            colour="yellow"
            disabled={!room.rectangular}
            label="Width"
            max={ROOM_LIMITS.max}
            metres={width}
            min={ROOM_LIMITS.min}
            onChange={(value) => resize({ width: value })}
            unit={unit}
          />
          <LengthCard
            colour="orange"
            disabled={!room.rectangular}
            label="Length"
            max={ROOM_LIMITS.max}
            metres={length}
            min={ROOM_LIMITS.min}
            onChange={(value) => resize({ length: value })}
            unit={unit}
          />
          <LengthCard
            colour="purple"
            disabled={!room.rectangular}
            label="Height"
            max={ROOM_LIMITS.maxHeight}
            metres={height}
            min={ROOM_LIMITS.minHeight}
            onChange={(value) => resize({ height: value })}
            unit={unit}
          />
          <div className="stat green">
            <span>Floor</span>
            <span className="stat-value stat-read">{formatArea(width * length, unit)}</span>
          </div>
        </div>
        <p className="note">
          {room.rectangular
            ? 'Measured inside, from wall to wall.'
            : 'This room has a custom shape, so change its walls in the full editor.'}
        </p>
      </Fold>
      <Fold
        label="Walls"
        swatch={hexOf(walls) ?? '#ffffff'}
        value={WALL_COLOURS.find(([, colour]) => colour === walls)?.[0]}
      >
        <Swatches
          options={WALL_COLOURS.map(([label, colour]) => ({ label, value: colour, colour }))}
          onPick={(colour) => paintWalls(room, colour)}
          value={walls}
        />
        <OwnColour
          colour={WALL_COLOURS.every(([, colour]) => colour !== walls) ? hexOf(walls) : null}
          onPick={(colour) => paintWalls(room, colour)}
        />
      </Fold>
      <Fold
        label="Floor"
        swatch={floorKind?.material.previewColor ?? hexOf(floor) ?? '#ffffff'}
        value={floorKind?.label}
      >
        <Swatches
          options={FLOORS.map(({ ref, label, material }) => ({
            label,
            value: ref,
            colour: material.previewColor ?? '#ffffff',
            picture: resolveCdnUrl(material.previewThumbnailUrl) ?? undefined,
          }))}
          onPick={(ref) => paintFloor(room, ref)}
          value={floor}
        />
        <OwnColour colour={hexOf(floor)} onPick={(colour) => paintFloor(room, colour)} />
      </Fold>
      <Fold label="More tools">
        {/* A full page load: the two editors keep the scene in the same place. */}
        <a className="button light" href={fullEditor}>
          <SlidersHorizontal aria-hidden size={20} /> Pascal’s full editor
        </a>
        <p className="note">It has every building tool, and works best with a mouse.</p>
      </Fold>
    </>
  )
}

const LOOKS: readonly { value: StageView; label: string }[] = [
  { value: 'corner', label: 'Corner' },
  { value: 'front', label: 'Front' },
  { value: 'above', label: 'Above' },
]

function LightingSettings({ room, lighting }: { room: Room; lighting: RoomLighting }) {
  const { mood, exposure } = lighting
  return (
    <>
      <Fold label="Lighting" swatch={moodSwatch(mood)} value={mood.label}>
        <div className="moods">
          {MOODS.map((option) => (
            <button
              aria-pressed={option.id === mood.id}
              key={option.id}
              onClick={() => setLighting(room, { mood: option, exposure })}
              type="button"
            >
              <i aria-hidden style={{ background: moodSwatch(option) }} />
              {option.label}
            </button>
          ))}
        </div>
      </Fold>
      <Slider
        label="Brightness"
        max={EXPOSURE.max}
        min={EXPOSURE.min}
        onChange={(value, done) => setLighting(room, { mood, exposure: value }, done)}
        shown={`${Math.round(exposure * 100)}%`}
        step={0.05}
        value={exposure}
      />
    </>
  )
}

const LAMP_COLOURS = [
  ['Warm', '#ffc98a'],
  ['Amber', '#ff9d3c'],
  ['Soft white', '#fff1dc'],
  ['Daylight', '#ffffff'],
  ['Red', '#ff4a55'],
  ['Pink', '#ff6fb5'],
  ['Violet', '#a566ff'],
  ['Blue', '#4b8dff'],
  ['Cyan', '#54e0ff'],
  ['Green', '#5cf08c'],
] as const

export function LampSettings({ item }: { item: ItemNode }) {
  const lamp = readLamp(item)
  const { on, brightness, reach, colour } = lamp ?? { ...NEW_LAMP, on: false }
  const change = (next: Partial<Lamp>, done?: boolean) =>
    setLamp(item, { on, brightness, reach, colour, ...next }, done)
  return (
    <section className="group">
      <Switch
        label={isLampAsset(item.asset) ? 'Light on' : 'Gives off light'}
        on={on}
        onChange={(next) => change({ on: next })}
      />
      {on && (
        <>
          <Slider
            label="Glow"
            max={1}
            min={0.05}
            onChange={(value, done) => change({ brightness: value }, done)}
            shown={`${Math.round(brightness * 100)}%`}
            step={0.05}
            value={brightness}
          />
          <Slider
            label="Range"
            max={LAMP_REACH.max}
            min={LAMP_REACH.min}
            onChange={(value, done) => change({ reach: value }, done)}
            shown={`${reach.toFixed(1)} m`}
            step={0.1}
            value={reach}
          />
          <Swatches
            options={LAMP_COLOURS.map(([label, value]) => ({ label, value, colour: value }))}
            onPick={(value) => change({ colour: value })}
            value={colour}
          />
          <OwnColour
            colour={LAMP_COLOURS.every(([, value]) => value !== colour) ? colour : null}
            onPick={(value) => change({ colour: value })}
          />
        </>
      )}
    </section>
  )
}

const ADD_TABS = [
  { value: 'furniture', label: 'Furniture' },
  { value: 'lights', label: 'Lights' },
  { value: 'photo', label: 'Photo' },
  { value: 'openings', label: 'Doors' },
] as const
export type AddTab = (typeof ADD_TABS)[number]['value']

export function AddPanel({
  tab,
  onTab,
  ...props
}: PanelProps & { tab: AddTab; onTab: (tab: AddTab) => void }) {
  return (
    <>
      <Segments label="What to add" onChange={onTab} options={ADD_TABS} value={tab} />
      {tab === 'furniture' && <FurniturePanel {...props} />}
      {tab === 'lights' && (
        <>
          <Cards {...props} items={LAMPS} />
          <p className="note">
            Anything else can glow too, like a neon sign from a photo: tap it in the room and switch
            on “Gives off light”.
          </p>
        </>
      )}
      {tab === 'photo' && <PhotoPanel {...props} />}
      {tab === 'openings' && <OpeningsPanel {...props} />}
    </>
  )
}

function OpeningsPanel({ room, facingWall, onAdded, onMessage }: PanelProps) {
  const add = (kind: 'door' | 'window') => {
    const wall = facingWall()
    const id = wall && addOpening(kind, room, wall)
    if (id) onAdded(id)
    else
      onMessage(`There is no space for a ${kind} on this wall. Turn the room to use another one.`)
  }
  return (
    <>
      <div className="stats">
        <button className="tile sky" onClick={() => add('door')} type="button">
          <DoorOpen aria-hidden size={24} /> Door
        </button>
        <button className="tile yellow" onClick={() => add('window')} type="button">
          <PanelTop aria-hidden size={24} /> Window
        </button>
      </div>
      <p className="note">They go on the wall facing you. Then drag one to slide it along.</p>
    </>
  )
}

const LAMPS = CATALOG_ITEMS.filter(isLampAsset)
const CATALOG = CATALOG_ITEMS.filter(
  (item) =>
    !item.tool && item.category !== 'outdoor' && (!item.attachTo || item.attachTo === 'wall-side'),
)
const CATALOG_TABS = [
  { value: 'furniture', label: 'Furniture' },
  { value: 'kitchen', label: 'Kitchen' },
  { value: 'bathroom', label: 'Bath' },
  { value: 'appliance', label: 'Tech' },
] as const

function FurniturePanel(props: PanelProps) {
  const [tab, setTab] = useState<(typeof CATALOG_TABS)[number]['value']>('furniture')
  const [search, setSearch] = useState('')
  const wanted = search.trim().toLowerCase()
  const items = CATALOG.filter((item) =>
    wanted
      ? item.name.toLowerCase().includes(wanted) || item.tags?.some((tag) => tag.includes(wanted))
      : item.category === tab,
  )
  return (
    <>
      <input
        aria-label="Search furniture"
        className="text-field"
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search"
        type="search"
        value={search}
      />
      {!wanted && (
        <Segments label="Category" onChange={setTab} options={CATALOG_TABS} value={tab} />
      )}
      {items.length === 0 ? (
        <p className="note">Nothing by that name. You can add your own from a photo.</p>
      ) : (
        <Cards {...props} items={items} />
      )}
    </>
  )
}

function Cards({
  items,
  room,
  unit,
  facingWall,
  onAdded,
}: PanelProps & { items: readonly CatalogItem[] }) {
  const add = ({ tool: _tool, ...asset }: CatalogItem) =>
    onAdded(addItem(asset, room, facingWall()))
  return (
    <div className="cards">
      {items.map((item) => (
        <button className="card" key={item.id} onClick={() => add(item)} type="button">
          <img alt="" loading="lazy" src={item.thumbnail} />
          <strong>{item.name}</strong>
          <span>{formatSize(item.dimensions ?? [1, 1, 1], unit)}</span>
        </button>
      ))}
    </div>
  )
}

const PHOTO_KINDS: readonly {
  value: PhotoKind
  label: string
  icon: LucideIcon
  colour: CardColour
}[] = [
  { value: 'furniture', label: 'Furniture', icon: Sofa, colour: 'yellow' },
  { value: 'poster', label: 'Poster', icon: Frame, colour: 'purple' },
  { value: 'rug', label: 'Rug', icon: RectangleHorizontal, colour: 'green' },
  { value: 'curtain', label: 'Curtain', icon: Blinds, colour: 'orange' },
]

type TypedSize = { width: number | null; height: number | null; depth: number | null }
const NO_SIZE: TypedSize = { width: null, height: null, depth: null }

function PhotoPanel({ room, unit, facingWall, onAdded, onMessage }: PanelProps) {
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [kind, setKind] = useState<PhotoKind>('furniture')
  const [name, setName] = useState('')
  const [cropped, setCropped] = useState(true)
  const [size, setSize] = useState<TypedSize>(NO_SIZE)
  const [busy, setBusy] = useState(false)
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.previewUrl)), [photo])

  const choose = async (file: File | undefined) => {
    if (!file) return
    try {
      setPhoto(await openPhoto(file))
      setSize(NO_SIZE)
      setCropped(true)
      const title = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')
      setName(/^(image|img|photo|screenshot)?[\s\d]*$/i.test(title) ? '' : title)
    } catch (error) {
      onMessage(error instanceof Error ? error.message : 'That picture could not be opened.')
    }
  }

  if (!photo) {
    return (
      <>
        <label className="photo-drop">
          <ImagePlus aria-hidden size={40} strokeWidth={1.8} />
          Choose a picture
          <PhotoInput onChoose={choose} />
        </label>
        <p className="note">
          Use a picture of one thing, seen straight from the front. Rugs work best seen from above.
          You type the real size next, and it stands in the room at exactly that size.
        </p>
      </>
    )
  }

  const box = photoBox(photo, cropped)
  const ratio = box.height / box.width
  const flat = kind !== 'furniture'
  const ready = size.width !== null && size.height !== null && (flat || size.depth !== null)
  // A flat thing has the proportions of its picture until the person types otherwise.
  const setWidth = (width: number) =>
    setSize((now) => ({ ...now, width, height: now.height ?? (flat ? width * ratio : null) }))
  const setHeight = (height: number) =>
    setSize((now) => ({ ...now, height, width: now.width ?? (flat ? height / ratio : null) }))

  const place = async () => {
    if (!ready) return
    setBusy(true)
    try {
      const { texture, thumbnail } = await preparePhoto(photo, kind, cropped)
      const model = buildPhotoModel(kind, texture)
      const sha = await sha256Hex(model)
      const stored = await getArtifactStore().put(sha, model, 'model/gltf-binary')
      const width = size.width!
      const height = size.height!
      const dimensions: [number, number, number] =
        kind === 'furniture'
          ? [width, height, size.depth!]
          : kind === 'rug'
            ? [width, FLAT_DEPTH.rug, height]
            : [width, height, FLAT_DEPTH[kind]]
      const label = PHOTO_KINDS.find((option) => option.value === kind)!.label
      const asset = photoAsset({
        kind,
        name: name.trim() || label,
        src: `artifact://${stored}`,
        thumbnail,
        size: dimensions,
      })
      onAdded(addItem(asset, room, facingWall()))
      setPhoto(null)
    } catch {
      onMessage('The picture could not be saved. Check the connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="photo-preview">
        <img alt="Your upload" src={photo.previewUrl} />
        <label className="button light">
          Change
          <PhotoInput onChoose={choose} />
        </label>
      </div>
      <section className="group">
        <h3>What is it?</h3>
        <div className="stats">
          {PHOTO_KINDS.map(({ value, label, icon: Icon, colour }) => (
            <button
              aria-pressed={kind === value}
              className={`tile ${colour}`}
              key={value}
              onClick={() => {
                setKind(value)
                setSize(NO_SIZE)
              }}
              type="button"
            >
              <Icon aria-hidden size={22} /> {label}
            </button>
          ))}
        </div>
        <input
          aria-label="Name"
          className="text-field"
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name (optional)"
          value={name}
        />
      </section>
      <section className="group">
        <h3>Real size</h3>
        <div className="stats">
          <LengthCard
            colour="yellow"
            label="Width"
            metres={size.width}
            onChange={setWidth}
            unit={unit}
          />
          <LengthCard
            colour="orange"
            label={kind === 'rug' ? 'Length' : 'Height'}
            metres={size.height}
            onChange={setHeight}
            unit={unit}
          />
          {!flat && (
            <LengthCard
              colour="purple"
              label="Depth"
              metres={size.depth}
              onChange={(depth) => setSize((now) => ({ ...now, depth }))}
              unit={unit}
            />
          )}
        </div>
        {flat && (
          <p className="note">
            Type one side and the other follows the picture ({toDisplay(ratio, 'cm') / 100} times as{' '}
            {kind === 'rug' ? 'long' : 'high'} as it is wide). Change either to match the real
            thing.
          </p>
        )}
        <label
          className="note"
          style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}
        >
          <input
            checked={cropped}
            onChange={(event) => {
              setCropped(event.target.checked)
              if (flat) setSize(NO_SIZE)
            }}
            style={{ width: 22, height: 22, accentColor: 'var(--ink)' }}
            type="checkbox"
          />
          Cut off the empty edges around it
        </label>
      </section>
      <button className="button" disabled={!ready || busy} onClick={place} type="button">
        {busy ? 'Saving…' : 'Put in room'}
      </button>
    </>
  )
}

function PhotoInput({ onChoose }: { onChoose: (file: File | undefined) => void }) {
  return (
    <input
      accept="image/*"
      className="visually-hidden"
      onChange={(event) => {
        onChoose(event.target.files?.[0])
        event.target.value = ''
      }}
      type="file"
    />
  )
}

const WALL_COLOURS = [
  ['White', '#ffffff'],
  ['Cream', '#f7efdf'],
  ['Oat', '#e8dccb'],
  ['Blush', '#f6d5d5'],
  ['Peach', '#ffd9bd'],
  ['Butter', '#fdeba8'],
  ['Sage', '#cbd8c0'],
  ['Mint', '#cdeee0'],
  ['Sky', '#cfe5f7'],
  ['Lilac', '#ddd3f3'],
  ['Grey', '#d9dade'],
  ['Clay', '#c98d74'],
  ['Forest', '#4f6b57'],
  ['Navy', '#39496b'],
  ['Charcoal', '#4a4a4f'],
] as const
const FLOORS = [
  ['wood-woodparquet14', 'Pale parquet'],
  ['wood-woodfloor033', 'Light boards'],
  ['wood-woodfine2', 'Birch'],
  ['wood-woodfine22', 'Oak'],
  ['wood-floorplank1', 'Honey planks'],
  ['wood-hungarianparquet10', 'Herringbone'],
  ['wood-woodfloor057', 'Walnut boards'],
  ['wood-woodfloor035', 'Dark boards'],
  ['wood-woodfloor003', 'Grey boards'],
  ['flooring-terrazzo009', 'Terrazzo'],
  ['flooring-statuarettowhite', 'White marble'],
  ['flooring-tiles3', 'Checker tiles'],
  ['flooring-tiles036', 'White tiles'],
  ['flooring-tile86', 'Terracotta tiles'],
  ['concrete-concrete034', 'Concrete'],
].flatMap(([id, label]) => {
  const material = MATERIAL_CATALOG.find((entry) => entry.id === id)
  return material ? [{ ref: toLibraryMaterialRef(material.id), label: label!, material }] : []
})

const hexOf = (finish: unknown) =>
  typeof finish === 'string' && finish.startsWith('#') ? finish : null

function Swatches<T extends string>({
  options,
  value,
  onPick,
}: {
  options: readonly { label: string; value: T; colour: string; picture?: string }[]
  value: unknown
  onPick: (value: T) => void
}) {
  return (
    <div className="swatches">
      {options.map((option) => (
        <button
          aria-label={option.label}
          aria-pressed={option.value === value}
          className="swatch"
          key={option.value}
          onClick={() => onPick(option.value)}
          style={{
            backgroundColor: option.colour,
            backgroundImage: option.picture && `url("${option.picture}")`,
          }}
          title={option.label}
          type="button"
        />
      ))}
    </div>
  )
}

/** The system colour picker reports every shade on the way; only the last one is an edit. */
function OwnColour({
  colour,
  onPick,
}: {
  colour: string | null
  onPick: (colour: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => {
    if (!draft) return
    const timer = setTimeout(() => {
      onPick(draft)
      setDraft(null)
    }, 400)
    return () => clearTimeout(timer)
  }, [draft, onPick])
  return (
    <label className="button light" style={{ position: 'relative' }}>
      <span
        aria-hidden
        style={{
          width: 24,
          height: 24,
          border: '2px solid #fff',
          borderRadius: 99,
          background:
            draft ??
            colour ??
            'conic-gradient(#ff8a8a, #ffdb57, #8fe3a0, #92d3ff, #c3aeff, #ff8a8a)',
        }}
      />
      Your own colour
      <input
        onChange={(event) => setDraft(event.target.value)}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0 }}
        type="color"
        value={draft ?? colour ?? '#ffd9bd'}
      />
    </label>
  )
}
