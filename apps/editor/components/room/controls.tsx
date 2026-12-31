'use client'

import { ChevronDown } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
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

/**
 * The browser's own `change` is not enough: showing the value while it moves can make the browser
 * think nothing changed since.
 */
const LET_GO = ['change', 'pointerup', 'touchend', 'touchcancel', 'keyup', 'blur']

/** Follows the finger as it moves; `done` tells the last value, which is the edit. */
export function Slider({
  label,
  shown,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string
  /** The value as a person reads it. */
  shown: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number, done: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const moving = useRef<number | null>(null)
  const latest = useRef(onChange)
  latest.current = onChange
  useEffect(() => {
    const finish = () => {
      if (moving.current === null) return
      latest.current(moving.current, true)
      moving.current = null
    }
    const element = input.current
    for (const event of LET_GO) element?.addEventListener(event, finish)
    return () => {
      for (const event of LET_GO) element?.removeEventListener(event, finish)
      finish()
    }
  }, [])
  return (
    <label className="slider">
      <span>
        {label} <output>{shown}</output>
      </span>
      <input
        aria-valuetext={shown}
        max={max}
        min={min}
        onChange={(event) => {
          moving.current = event.target.valueAsNumber
          onChange(moving.current, false)
        }}
        ref={input}
        step={step}
        style={{ '--at': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        type="range"
        value={value}
      />
    </label>
  )
}

export function Switch({
  label,
  on,
  onChange,
}: {
  label: string
  on: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <label className="switch">
      {label}
      <input
        checked={on}
        onChange={(event) => onChange(event.target.checked)}
        aria-checked={on}
        role="switch"
        type="checkbox"
      />
    </label>
  )
}

/** A row that opens to show what is under it. */
export function Fold({
  label,
  value,
  swatch,
  children,
}: {
  label: string
  value?: string
  swatch?: string
  children: ReactNode
}) {
  return (
    <details className="fold" name="room-settings">
      <summary>
        <span>{label}</span>
        {swatch && <i aria-hidden className="dot" style={{ background: swatch }} />}
        {value && <em>{value}</em>}
        <ChevronDown aria-hidden size={18} strokeWidth={2.4} />
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  )
}
