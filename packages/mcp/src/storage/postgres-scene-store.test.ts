import { describe, expect, test } from 'bun:test'
import { createHash, randomUUID } from 'node:crypto'
import type { SceneGraph } from '@pascal-app/core/clone-scene-graph'
import { connectPostgres, PostgresArtifactStore, PostgresFiles, postgresUrl } from './postgres'
import { PostgresSceneStore } from './postgres-scene-store'
import { SceneInvalidError, SceneNotFoundError, SceneVersionConflictError } from './types'

const graph = (type: string) =>
  ({ nodes: { site_1: { id: 'site_1', type } }, rootNodeIds: ['site_1'] }) as unknown as SceneGraph

test('a database add-on counts on Vercel alone, unless named for Pascal', () => {
  const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv
  expect(postgresUrl(env({ DATABASE_URL: 'postgres://other' }))).toBeNull()
  expect(postgresUrl(env({ VERCEL: '1', DATABASE_URL: 'postgres://a' }))).toBe('postgres://a')
  expect(postgresUrl(env({ VERCEL: '1', STORAGE_DATABASE_URL: 'postgres://c' }))).toBe(
    'postgres://c',
  )
  expect(postgresUrl(env({ PASCAL_POSTGRES_URL: 'postgres://b' }))).toBe('postgres://b')
  expect(() => postgresUrl(env({ VERCEL: '1' }))).toThrow('Connect a Postgres database')
})

// Needs a throwaway database: PASCAL_TEST_POSTGRES_URL=postgres://… bun test
const url = process.env.PASCAL_TEST_POSTGRES_URL ?? ''
describe.skipIf(!url)('scenes and files in Postgres', () => {
  const store = new PostgresSceneStore(url)

  test('saves, lists, renames and deletes, one version at a time', async () => {
    const owner = `owner-${randomUUID()}`
    const made = await store.save({ name: 'Bedroom', ownerId: owner, graph: graph('site') })
    expect(made.version).toBe(1)
    const saved = await store.save({
      id: made.id,
      name: 'Bedroom',
      graph: graph('changed'),
      expectedVersion: 1,
    })
    expect(saved.version).toBe(2)
    expect((await store.load(made.id))?.graph).toEqual(graph('changed'))
    expect((await store.load(made.id))?.graphHash).toBe(saved.graphHash)
    expect((await store.list({ ownerId: owner })).map((scene) => scene.id)).toEqual([made.id])
    expect((await store.rename(made.id, 'Study', { expectedVersion: 2 })).version).toBe(3)
    expect((await store.getSceneVersion(made.id))?.version).toBe(3)

    const stale = { id: made.id, name: 'Old', graph: graph('stale'), expectedVersion: 2 }
    await expect(store.save(stale)).rejects.toBeInstanceOf(SceneVersionConflictError)
    await expect(store.save({ ...stale, expectedVersion: undefined })).rejects.toBeInstanceOf(
      SceneInvalidError,
    )
    await expect(store.rename('missing-scene', 'X')).rejects.toBeInstanceOf(SceneNotFoundError)
    expect((await store.delete(made.id)).deleted).toBe(true)
    expect(await store.load(made.id)).toBeNull()
  })

  test('lets one of two saves from the same version through', async () => {
    const { id } = await store.save({ name: 'Race', graph: graph('site') })
    const results = await Promise.allSettled(
      ['a', 'b'].map((type) =>
        store.save({ id, name: 'Race', graph: graph(type), expectedVersion: 1 }),
      ),
    )
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    await store.delete(id)
  })

  test('ignores settings in a hosted address that the server refuses', async () => {
    const hosted = new URL(url)
    hosted.searchParams.set('channel_binding', 'require')
    hosted.searchParams.set('supa', 'base-pooler.x')
    const sql = await connectPostgres(hosted.href)
    expect((await sql`SELECT 1 AS one`)[0]?.one).toBe(1)
  })

  test('keeps files byte for byte and refuses a wrong artifact hash', async () => {
    const files = new PostgresFiles(url)
    const id = randomUUID()
    const bytes = new Uint8Array([0, 255, 7, 0, 92])
    expect(await files.stamp('test', id)).toBeNull()
    await files.write('test', id, bytes)
    const first = await files.stamp('test', id)
    expect(new Uint8Array((await files.read('test', id))!)).toEqual(bytes)
    expect(await files.list('test')).toContain(id)
    await files.write('test', id, new Uint8Array())
    expect(await files.stamp('test', id)).not.toBe(first)
    expect((await files.read('test', id))?.byteLength).toBe(0)
    await files.remove('test', id)
    expect(await files.read('test', id)).toBeNull()

    const artifacts = new PostgresArtifactStore(url)
    const sha = createHash('sha256').update(bytes).digest('hex')
    await expect(artifacts.put('0'.repeat(64), bytes)).rejects.toThrow('hash mismatch')
    await artifacts.put(sha, bytes)
    await artifacts.put(sha, bytes)
    expect(new Uint8Array((await artifacts.read(sha))!)).toEqual(bytes)
  })
})
