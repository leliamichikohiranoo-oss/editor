export type LengthUnit = 'cm' | 'in'

const METRES_PER_INCH = 0.0254

/** Metres as the number a person reads and types: tenths of a centimetre, or of an inch. */
export function toDisplay(metres: number, unit: LengthUnit): number {
  const value = unit === 'cm' ? metres * 100 : metres / METRES_PER_INCH
  return Math.round(value * 10) / 10
}

export const fromDisplay = (value: number, unit: LengthUnit): number =>
  unit === 'cm' ? value / 100 : value * METRES_PER_INCH

/** Reads a typed length, with a comma or a point; null when it is not a size. */
export function parseLength(text: string, unit: LengthUnit): number | null {
  const value = Number(text.trim().replace(',', '.'))
  return text.trim() && Number.isFinite(value) && value > 0 ? fromDisplay(value, unit) : null
}

export const formatSize = (metres: readonly number[], unit: LengthUnit): string =>
  `${metres.map((value) => toDisplay(value, unit)).join(' × ')} ${unit}`

export const formatArea = (squareMetres: number, unit: LengthUnit): string =>
  unit === 'cm'
    ? `${(Math.round(squareMetres * 10) / 10).toFixed(1)} m²`
    : `${Math.round(squareMetres * 10.7639)} ft²`
