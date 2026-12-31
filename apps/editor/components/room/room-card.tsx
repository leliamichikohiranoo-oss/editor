'use client'

import { House, Pencil } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'
import type { CardColour } from './controls'
import { Sheet, useSheet } from './sheet'

export type RoomSummary = {
  id: string
  name: string
  version: number
  thumbnailUrl: string | null
  updatedLabel: string
}

export function RoomCard({ room, colour }: { room: RoomSummary; colour: CardColour }) {
  const router = useRouter()
  const sheet = useSheet()
  const [pictureFailed, setPictureFailed] = useState(false)
  const [name, setName] = useState(room.name)
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const change = async (method: 'PATCH' | 'DELETE', body?: string) => {
    setBusy(true)
    setProblem(null)
    try {
      const response = await fetch(`/api/scenes/${room.id}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'If-Match': `"${room.version}"` },
        body,
      })
      if (response.status === 409)
        return setProblem('This room just changed. Reload the page first.')
      if (!response.ok && !(method === 'DELETE' && response.status === 404)) throw new Error()
      sheet.close()
      router.refresh()
    } catch {
      setProblem('That did not work. Check the connection and try again.')
    } finally {
      setBusy(false)
    }
  }
  const rename = (event: FormEvent) => {
    event.preventDefault()
    const next = name.trim()
    if (!next || next === room.name) return sheet.close()
    void change('PATCH', JSON.stringify({ name: next }))
  }

  return (
    <li className="glass room-card">
      <Link href={`/project/${room.id}`}>
        <div className={`room-card-picture ${colour}`}>
          {room.thumbnailUrl && !pictureFailed ? (
            <img
              alt=""
              onError={() => setPictureFailed(true)}
              // A load that failed before hydration never reaches `onError`.
              ref={(image) => {
                if (image?.complete && image.naturalWidth === 0) setPictureFailed(true)
              }}
              src={room.thumbnailUrl}
            />
          ) : (
            <House aria-hidden size={44} strokeWidth={1.6} />
          )}
        </div>
        <div className="room-card-text">
          <h3>{room.name}</h3>
          <p>Changed {room.updatedLabel}</p>
        </div>
      </Link>
      <button
        aria-label={`Rename or delete ${room.name}`}
        className="icon-button filled"
        onClick={() => {
          setName(room.name)
          setRemoving(false)
          setProblem(null)
          sheet.open()
        }}
        type="button"
      >
        <Pencil aria-hidden size={18} />
      </button>

      <Sheet label={`Change ${room.name}`} sheet={sheet}>
        {removing ? (
          <div className="room-form">
            <h2>Delete “{room.name}”?</h2>
            <p className="note">The room and everything in it will be gone for good.</p>
            {problem && <p className="problem">{problem}</p>}
            <div className="row">
              <button className="button light" onClick={() => setRemoving(false)} type="button">
                Keep it
              </button>
              <button
                className="button"
                disabled={busy}
                onClick={() => change('DELETE')}
                style={{ background: 'var(--danger)' }}
                type="button"
              >
                {busy ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        ) : (
          <form className="room-form" onSubmit={rename}>
            <h2>Room name</h2>
            <input
              aria-label="Room name"
              className="text-field"
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              value={name}
            />
            {problem && <p className="problem">{problem}</p>}
            <div className="row">
              <button
                className="button light"
                onClick={() => setRemoving(true)}
                style={{ color: 'var(--danger)' }}
                type="button"
              >
                Delete room
              </button>
              <button className="button" disabled={busy || !name.trim()} type="submit">
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </Sheet>
    </li>
  )
}
