'use client'

import { Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useState } from 'react'
import { ROOM_LIMITS } from '@/lib/room/geometry'
import type { LengthUnit } from '@/lib/room/units'
import { LengthCard, Segments } from './controls'
import { Sheet, useSheet } from './sheet'

const STARTER_SIZE = { width: 4, length: 3.5, height: 2.5 }
export const UNIT_KEY = 'room-unit'

export function NewRoomButton() {
  const router = useRouter()
  const sheet = useSheet()
  const [name, setName] = useState('')
  const [size, setSize] = useState(STARTER_SIZE)
  const [unit, setUnit] = useState<LengthUnit>('cm')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (localStorage.getItem(UNIT_KEY) === 'in') setUnit('in')
  }, [])

  const create = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      const response = await fetch('/api/scenes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim() || 'My room',
          graph: { nodes: {}, rootNodeIds: [] },
        }),
      })
      if (!response.ok) throw new Error()
      const { id } = (await response.json()) as { id: string }
      const { width, length, height } = size
      router.push(`/project/${id}?${new URLSearchParams({ size: `${width},${length},${height}` })}`)
    } catch {
      setProblem('The room could not be made. Check the connection and try again.')
      setBusy(false)
    }
  }
  const limits = { min: ROOM_LIMITS.min, max: ROOM_LIMITS.max, unit }
  return (
    <>
      <button className="button" onClick={sheet.open} type="button">
        <Plus aria-hidden size={20} /> New room
      </button>
      <Sheet label="New room" sheet={sheet}>
        <form className="room-form" onSubmit={create}>
          <h2>New room</h2>
          <input
            aria-label="Room name"
            className="text-field"
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name, like Bedroom"
            value={name}
          />
          <Segments
            label="Units"
            onChange={(next) => {
              setUnit(next)
              localStorage.setItem(UNIT_KEY, next)
            }}
            options={[
              { value: 'cm', label: 'Centimetres' },
              { value: 'in', label: 'Inches' },
            ]}
            value={unit}
          />
          <div className="stats">
            <LengthCard
              colour="yellow"
              label="Width"
              metres={size.width}
              onChange={(width) => setSize((now) => ({ ...now, width }))}
              {...limits}
            />
            <LengthCard
              colour="orange"
              label="Length"
              metres={size.length}
              onChange={(length) => setSize((now) => ({ ...now, length }))}
              {...limits}
            />
            <LengthCard
              colour="purple"
              label="Height"
              metres={size.height}
              onChange={(height) => setSize((now) => ({ ...now, height }))}
              {...limits}
              max={ROOM_LIMITS.maxHeight}
              min={ROOM_LIMITS.minHeight}
            />
          </div>
          <p className="note">Measure inside, from wall to wall. You can change these later.</p>
          {problem && <p className="problem">{problem}</p>}
          <div className="row">
            <button className="button light" onClick={sheet.close} type="button">
              Cancel
            </button>
            <button className="button" disabled={busy} type="submit">
              {busy ? 'Making…' : 'Make room'}
            </button>
          </div>
        </form>
      </Sheet>
    </>
  )
}
