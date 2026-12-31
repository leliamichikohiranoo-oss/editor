import { useSyncExternalStore } from 'react'

/** Beside each other on a wide screen; over the room on an upright iPad; a sheet on a phone. */
export type Layout = 'wide' | 'upright' | 'phone'

const PHONE = '(max-width: 600px), (max-height: 500px)'
const UPRIGHT = '(orientation: portrait), (max-width: 900px)'

const read = (): Layout =>
  window.matchMedia(PHONE).matches
    ? 'phone'
    : window.matchMedia(UPRIGHT).matches
      ? 'upright'
      : 'wide'

function watch(onChange: () => void) {
  const queries = [PHONE, UPRIGHT].map((query) => window.matchMedia(query))
  for (const query of queries) query.addEventListener('change', onChange)
  return () => {
    for (const query of queries) query.removeEventListener('change', onChange)
  }
}

export const useLayout = (): Layout => useSyncExternalStore(watch, read, () => 'wide')
