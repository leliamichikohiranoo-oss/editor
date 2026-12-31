import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { resolvePublicUrl } from '@/lib/public-url'
import { safeNextPath } from '@/lib/safe-next-path'
import { LoginForm } from './login-form'
import '@/components/room/room.css'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Sign in' }

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const { next } = await searchParams
  const origin = resolvePublicUrl(
    new Request('http://localhost/login', { headers: await headers() }),
  )
  return (
    <div className="room-ui room-centre">
      <main className="glass room-form">
        <h1>Welcome back</h1>
        <LoginForm next={safeNextPath(next, origin)} />
      </main>
    </div>
  )
}
