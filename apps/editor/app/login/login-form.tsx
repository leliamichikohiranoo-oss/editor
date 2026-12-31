'use client'

import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'

export function LoginForm({ next }: { next: string }) {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (response.status === 429) {
        setError('Too many attempts. Try again in a minute.')
        return
      }
      if (!response.ok) {
        setError('That password is not right.')
        return
      }
      router.push(next)
      router.refresh()
    } catch {
      setError('Could not reach the editor.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="group" onSubmit={handleSubmit}>
      <label className="group">
        <span>Password</span>
        <input
          autoComplete="current-password"
          className="text-field"
          name="password"
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
      </label>
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
      <button className="button" disabled={submitting || password.length === 0} type="submit">
        {submitting ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  )
}
