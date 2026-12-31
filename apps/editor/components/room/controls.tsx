'use client'

import { type ReactNode, useEffect, useState } from 'react'
import { type LengthUnit, parseLength, toDisplay } from '@/lib/room/units'

export type CardColour = 'yellow' | 'orange' | 'purple' | 'green' | 'sky' | 'pink'

/** A coloured card whose big number is a real length a person can type over. */
export function LengthCard({
  label,
  metres,
  unit,
  colour,
  onChange,
  min = 0.01,
  max = 20,
  disabled,
}: {
  label: string
  /** Null while nothing has been typed yet. */
  metres: number | null
  unit: LengthUnit
  colour: CardColour
  /** False puts the last good number back. */
  onChange: (metres: number) => unknown
  min?: number
  max?: number
  disabled?: boolean
}) {
  const shown = metres === null ? '' : String(toDisplay(metres, unit))
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])

  const commit = () => {
    if (text === shown) return
    const typed = parseLength(text, unit)
    if (typed === null) return setText(shown)
    const value = Math.min(max, Math.max(min, typed))
    if (onChange(value) === false) setText(shown)
    else setText(String(toDisplay(value, unit)))
  }

  return (
    <label className={`stat ${colour}`}>
      <span>{label}</span>
      <span className="stat-value">
        <input
          aria-label={`${label}, ${unit}`}
          disabled={disabled}
          enterKeyHint="done"
          inputMode="decimal"
          onBlur={commit}
          onChange={(event) => setText(event.target.value)}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
          placeholder="–"
          value={text}
        />
        <small>{unit}</small>
      </span>
    </label>
  )
}

export function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <fieldset aria-label={label} className="segments" style={{ border: 0, margin: 0 }}>
      {options.map((option) => (
        <button
          aria-pressed={option.value === value}
          key={option.value}
          onClick={() => onChange(option.value)}
          type="button"
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  )
}

export function IconButton({
  label,
  children,
  className = '',
  ...props
}: { label: string; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      aria-label={label}
      className={`icon-button ${className}`}
      title={label}
      type="button"
      {...props}
    >
      {children}
    </button>
  )
}
