'use client'

import { type ReactNode, useCallback, useMemo, useRef } from 'react'

export function useSheet() {
  const ref = useRef<HTMLDialogElement>(null)
  const open = useCallback(() => ref.current?.showModal(), [])
  const close = useCallback(() => ref.current?.close(), [])
  return useMemo(() => ({ ref, open, close }), [open, close])
}

/** A glass card over the page. Escape and a tap beside it close it. */
export function Sheet({
  sheet,
  label,
  children,
}: {
  sheet: ReturnType<typeof useSheet>
  label: string
  children: ReactNode
}) {
  return (
    <dialog
      aria-label={label}
      className="glass sheet"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}
      ref={sheet.ref}
    >
      {children}
    </dialog>
  )
}
