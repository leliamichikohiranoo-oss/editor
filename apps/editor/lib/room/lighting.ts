import { type AnyNode, type ItemNode, type SitePresentation, useScene } from '@pascal-app/core'
import { CATALOG_ITEMS } from '@pascal-app/editor/catalog'
import { clamp, type Room, type Vec3 } from './geometry'

type Lit = { colour: string; level: number }
export type Mood = {
  id: string
  label: string
  /** The light from all around, against 1 for a bright day. */
  fill: Lit
  /** The one light that casts shadows. */
  key: Lit
  /** Comes in low from the side, like the sun near the horizon. */
  low?: boolean
}

const mood = (
  id: string,
  label: string,
  fill: [colour: string, level: number],
  key: [colour: string, level: number],
  low?: boolean,
): Mood => ({
  id,
  label,
  fill: { colour: fill[0], level: fill[1] },
  key: { colour: key[0], level: key[1] },
  low,
})

export const MOODS: readonly Mood[] = [
  mood('bright', 'Bright', ['#ffffff', 1], ['#fff6e8', 1]),
  mood('dim', 'Dim', ['#f1ece6', 0.38], ['#fff0dc', 0.35]),
  mood('dark', 'Dark', ['#c9cde0', 0.13], ['#d5d9ea', 0.12]),
  mood('midnight', 'Midnight', ['#5f70c9', 0.13], ['#7f95ff', 0.14]),
  mood('cream', 'Cream', ['#fff0d2', 0.9], ['#ffe8bf', 0.95]),
  mood('warm-yellow', 'Warm Yellow', ['#ffe08a', 0.75], ['#ffd666', 0.9]),
  mood('amber', 'Amber', ['#ffb35c', 0.5], ['#ff9a2e', 0.75]),
  mood('candlelight', 'Candlelight', ['#ff9d52', 0.2], ['#ffa552', 0.28]),
  mood('cool-blue', 'Cool Blue', ['#cfe4ff', 0.8], ['#b8d8ff', 0.8]),
  mood('cold-blue', 'Cold Blue', ['#8fbcff', 0.55], ['#6fa8ff', 0.7]),
  mood('steel', 'Steel', ['#b4c2d1', 0.5], ['#c2d0de', 0.5]),
  mood('dim-blue', 'Dim Blue', ['#6f8fd6', 0.26], ['#6f95ec', 0.25]),
  mood('stark-white', 'Stark White', ['#ffffff', 1.1], ['#ffffff', 1.6]),
  mood('moonlight', 'Moonlight', ['#7f93c9', 0.16], ['#c3d3ff', 0.42]),
  mood('golden-hour', 'Golden Hour', ['#ffd9a6', 0.5], ['#ffae4d', 1.3], true),
  mood('sunset-glow', 'Sunset Glow', ['#f0a3a3', 0.4], ['#ff7a45', 1.1], true),
  mood('twilight', 'Twilight', ['#a08fd8', 0.32], ['#e08fc0', 0.4], true),
  mood('forest', 'Forest', ['#a9d6a0', 0.5], ['#d7ef9a', 0.55]),
  mood('fluorescent', 'Fluorescent', ['#e6fff0', 1], ['#eafff4', 0.9]),
  mood('neon-red', 'Neon Red', ['#ff3b4e', 0.32], ['#ff2a3d', 0.6]),
  mood('neon-orange', 'Neon Orange', ['#ff8a2a', 0.36], ['#ff7a14', 0.6]),
  mood('neon-green', 'Neon Green', ['#3dff7a', 0.3], ['#2bff6a', 0.5]),
  mood('neon-blue', 'Neon Blue', ['#3a7bff', 0.36], ['#2a6bff', 0.7]),
  mood('neon-violet', 'Neon Violet', ['#a04dff', 0.36], ['#9238ff', 0.7]),
]

export type RoomLighting = {
  mood: Mood
  /** The whole picture's exposure, 1 as the mood comes. */
  exposure: number
}
export const EXPOSURE = { min: 0.4, max: 2 }
export const isDark = ({ fill }: Mood) => fill.level < 0.5

const shade = (colour: string, level: number) =>
  `color-mix(in oklab, ${colour} ${Math.round(clamp(level ** 0.6, 0, 1) * 100)}%, #14152a)`
/** What a mood looks like, for the button that picks it. */
export const moodSwatch = ({ fill, key }: Mood): string =>
  `linear-gradient(135deg, ${shade(key.colour, Math.max(key.level, fill.level))}, ${shade(fill.colour, fill.level)})`
/** What the mood lays over the page behind the room. */
export const moodPage = ({ fill, key }: Mood): string =>
  `color-mix(in srgb, ${shade(fill.colour, (fill.level + key.level) / 2)} 78%, transparent)`

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

export function readLighting(site: AnyNode | undefined): RoomLighting {
  const saved = record(site?.metadata?.roomLighting)
  return {
    mood: MOODS.find(({ id }) => id === saved.mood) ?? MOODS[0]!,
    exposure:
      typeof saved.exposure === 'number' ? clamp(saved.exposure, EXPOSURE.min, EXPOSURE.max) : 1,
  }
}

export const lightingPatch = (
  site: AnyNode,
  { mood: { id }, exposure }: RoomLighting,
): Partial<AnyNode> => ({
  metadata: { ...site.metadata, roomLighting: { mood: id, exposure } },
})

/** Every mood has the same lights and differs in their strength, so a change is instant. */
export function moodPresentation({ mood, exposure }: RoomLighting): SitePresentation {
  const { fill, key, low } = mood
  return {
    // Pascal draws a lamp's halo in full only under a dark theme.
    theme: isDark(mood) ? 'night' : 'studio',
    exposure,
    // Without it every edge is smoothed instead, which a small bright room gains more from.
    postprocessing: { ambientOcclusion: false },
    lighting: {
      ambient: { color: fill.colour, intensity: 1.1 * fill.level },
      hemi: { sky: fill.colour, ground: '#e9e2d8', intensity: 0.9 * fill.level },
      lights: [
        {
          position: low ? [12, 7, 9] : [5, 16, 8],
          color: key.colour,
          intensity: 1.7 * key.level,
          castShadow: true,
        },
        { position: [-10, 8, 6], color: fill.colour, intensity: 0.5 * fill.level },
      ],
      environment: { source: 'gradient', intensity: 0.6 * fill.level },
    },
  }
}

export type Lamp = {
  on: boolean
  /** 0–1. */
  brightness: number
  /** How far its light gets, in metres. */
  reach: number
  colour: string
}
export const LAMP_REACH = { min: 0.5, max: 8 }
export const NEW_LAMP: Lamp = { on: true, brightness: 0.6, reach: 3.5, colour: '#ffc98a' }
/** Candela at full brightness: lights a few metres of a dark room without washing it out. */
const FULL = 7

const LAMP_IDS = new Set(
  CATALOG_ITEMS.filter(
    (item) =>
      item.tags?.includes('lighting') || item.interactive?.effects?.some((e) => e.kind === 'light'),
  )
    .filter((item) => !item.interactive?.effects?.some((effect) => effect.kind === 'animation'))
    .map((item) => item.id),
)
export const isLampAsset = ({ id }: { id: string }) => LAMP_IDS.has(id)

/** The light an item gives, or null for one that is not a lamp. */
export function readLamp(item: ItemNode): Lamp | null {
  const saved = record(item.metadata?.lamp)
  if (typeof saved.on !== 'boolean')
    return isLampAsset(item.asset) ? { ...NEW_LAMP, on: false } : null
  const number = (value: unknown, otherwise: number, min: number, max: number) =>
    typeof value === 'number' ? clamp(value, min, max) : otherwise
  return {
    on: saved.on,
    brightness: number(saved.brightness, NEW_LAMP.brightness, 0, 1),
    reach: number(saved.reach, NEW_LAMP.reach, LAMP_REACH.min, LAMP_REACH.max),
    colour: typeof saved.colour === 'string' ? saved.colour : NEW_LAMP.colour,
  }
}

/** Where the bulb is in an item of this size, and how far from it the item itself glows. */
function bulbOf(item: ItemNode, [width, height, depth]: Vec3): { offset: Vec3; body: number } {
  const { attachTo } = item.asset
  // A sign on the wall shines as a whole, into the room.
  if (attachTo && attachTo !== 'ceiling')
    return { offset: [0, height / 2, depth + 0.08], body: Math.max(width, height, 0.3) }
  const body = clamp(height * 0.3, 0.12, 0.5)
  return { offset: [0, height * (attachTo === 'ceiling' ? 0.3 : 0.75), 0], body }
}

/** The fields that make an item of this size give this light. */
export function lampPatch(item: ItemNode, lamp: Lamp, size: Vec3): Partial<ItemNode> {
  const { offset, body } = bulbOf(item, size)
  return {
    metadata: { ...item.metadata, lamp },
    asset: {
      ...item.asset,
      interactive: {
        controls: [],
        effects: lamp.on
          ? [
              {
                kind: 'light',
                color: lamp.colour,
                intensityRange: [0, FULL * lamp.brightness],
                distance: lamp.reach,
                offset,
                bodyGlow: body,
                glow: {
                  size: clamp(body * 2 + lamp.reach * 0.25, 0.3, 3),
                  strength: 0.35 * lamp.brightness,
                },
              },
            ]
          : [],
      },
    },
  }
}

export const siteOf = (room: Room): AnyNode | undefined =>
  room.siteId ? useScene.getState().nodes[room.siteId] : undefined
