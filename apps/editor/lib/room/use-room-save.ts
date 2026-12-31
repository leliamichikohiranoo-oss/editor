'use client'

import type { SerializedScene } from '@pascal-app/core/document'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SceneMeta } from '@/components/scene-loader'
import { isEmptyGraphOverwrite } from '@/lib/empty-graph-guard'

/**
 * Saves the room to the server, one version at a time. `conflict` is set once another device has
 * saved in between; nothing is written over its copy.
 */
export function useRoomSave(initial: SceneMeta) {
  const { id } = initial
  const stored = useRef(initial)
  const [name, setName] = useState(initial.name)
  const [conflict, setConflict] = useState(false)

  const send = useCallback(
    async (method: 'PUT' | 'PATCH', body: BodyInit, keepalive?: boolean) => {
      const response = await fetch(`/api/scenes/${id}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'If-Match': String(stored.current.version),
        },
        body,
        keepalive,
      })
      if (response.status === 409) setConflict(true)
      if (!response.ok) throw new Error(`Save failed (${response.status})`)
      stored.current = (await response.json()) as SceneMeta
    },
    [id],
  )
  // Saves and renames share a version number, so each waits for the one before it.
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const enqueue = useCallback((run: () => Promise<void>) => {
    const next = queue.current.catch(() => {}).then(run)
    queue.current = next
    return next
  }, [])

  const save = useCallback(
    (scene: SerializedScene, options?: { keepalive?: boolean }) => {
      const run = () => {
        if (isEmptyGraphOverwrite(scene.nodeCount, stored.current.nodeCount))
          throw new Error('Refusing to save an empty room over a furnished one')
        return send(
          'PUT',
          new Blob(
            ['{"name":', JSON.stringify(stored.current.name), ',"graph":', scene.json, '}'],
            {
              type: 'application/json',
            },
          ),
          options?.keepalive,
        )
      }
      // A page that is closing has no time to wait for its turn.
      return options?.keepalive ? run() : enqueue(async () => run())
    },
    [send, enqueue],
  )

  const rename = useCallback(
    async (next: string) => {
      setName(next)
      try {
        await enqueue(() => send('PATCH', JSON.stringify({ name: next })))
      } catch {
        setName(stored.current.name)
      }
    },
    [send, enqueue],
  )

  // Coming back to the page is when another device's changes are noticed.
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== 'visible') return
      await queue.current.catch(() => {})
      const response = await fetch(`/api/scenes/${id}`, { cache: 'no-store' }).catch(() => null)
      if (!response?.ok) return
      const { version } = (await response.json()) as SceneMeta
      if (version > stored.current.version) setConflict(true)
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [id])

  return { name, rename, save, conflict }
}
