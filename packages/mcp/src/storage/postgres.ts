import { createHash } from 'node:crypto'
import postgres from 'postgres'

export type PostgresClient = postgres.Sql

export class PostgresNotConnectedError extends Error {
  constructor() {
    super('Connect a Postgres database to this Vercel project, then redeploy.')
    this.name = 'PostgresNotConnectedError'
  }
}

/**
 * The database a hosted editor keeps everything in, or null to use the local disk.
 *
 * `PASCAL_POSTGRES_URL` always counts. The general names a database add-on sets count on Vercel
 * alone, where the disk does not last; elsewhere they may belong to another program. Vercel puts
 * the prefix chosen when a database is connected before them (`STORAGE_DATABASE_URL`).
 */
export function postgresUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.PASCAL_POSTGRES_URL) return env.PASCAL_POSTGRES_URL
  if (!env.VERCEL) return null
  const prefixed = Object.keys(env)
    .filter((name) => /_(POSTGRES|DATABASE)_URL$/.test(name))
    .sort()
  for (const name of ['POSTGRES_URL', 'DATABASE_URL', ...prefixed]) {
    const url = env[name]
    if (url && /^postgres(ql)?:\/\//.test(url)) return url
  }
  throw new PostgresNotConnectedError()
}

// A schema of its own: Supabase serves the tables of `public` to anyone with its public key.
const TABLES = `
  CREATE SCHEMA IF NOT EXISTS pascal;
  CREATE TABLE IF NOT EXISTS pascal.scenes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    project_id TEXT,
    owner_id TEXT,
    thumbnail_url TEXT,
    version INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    node_count INTEGER NOT NULL,
    graph_json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pascal.files (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    stamp TEXT NOT NULL,
    bytes BYTEA NOT NULL,
    PRIMARY KEY (kind, id)
  );
`
const SETUP_LOCK = 7_215_431

const clients = new Map<string, Promise<PostgresClient>>()

/** One small pool per process and database, with the tables in place. */
export function connectPostgres(url: string): Promise<PostgresClient> {
  const existing = clients.get(url)
  if (existing) return existing
  const connecting = (async () => {
    const address = new URL(url)
    const local = /^(localhost|127\.0\.0\.1)$/.test(address.hostname)
    const ssl = address.searchParams.get('sslmode') ?? (local ? 'disable' : 'require')
    // The driver sends every other setting in the address to the server, and hosted ones carry some
    // it refuses (`channel_binding`, `supa`).
    address.search = ''
    const sql = postgres(address.href, {
      max: 3,
      idle_timeout: 20,
      // Hosted databases sit behind poolers that keep no prepared statements.
      prepare: false,
      onnotice: () => {},
      ssl: ssl === 'disable' ? false : ssl === 'verify-full' ? 'verify-full' : 'require',
    })
    try {
      await sql.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(${SETUP_LOCK})`
        await tx.unsafe(TABLES)
      })
    } catch (error) {
      await sql.end({ timeout: 1 })
      throw error
    }
    return sql
  })()
  clients.set(url, connecting)
  // A database that was asleep or unreachable is tried again on the next request.
  connecting.catch(() => clients.delete(url))
  return connecting
}

/** Small named files in Postgres, for what a local editor keeps on disk beside its database. */
export class PostgresFiles {
  constructor(private readonly url: string) {}

  async read(kind: string, id: string): Promise<Uint8Array | null> {
    const sql = await connectPostgres(this.url)
    const [row] = await sql`SELECT bytes FROM pascal.files WHERE kind = ${kind} AND id = ${id}`
    return row ? (row.bytes as Uint8Array) : null
  }

  /** Changes with every write; null while there is no such file. */
  async stamp(kind: string, id: string): Promise<string | null> {
    const sql = await connectPostgres(this.url)
    const [row] = await sql`SELECT stamp FROM pascal.files WHERE kind = ${kind} AND id = ${id}`
    return row ? (row.stamp as string) : null
  }

  async write(kind: string, id: string, bytes: Uint8Array): Promise<void> {
    const sql = await connectPostgres(this.url)
    const stamp = crypto.randomUUID()
    await sql`
      INSERT INTO pascal.files (kind, id, stamp, bytes)
      VALUES (${kind}, ${id}, ${stamp}, ${Buffer.from(bytes)})
      ON CONFLICT (kind, id) DO UPDATE SET stamp = EXCLUDED.stamp, bytes = EXCLUDED.bytes`
  }

  async remove(kind: string, id: string): Promise<void> {
    const sql = await connectPostgres(this.url)
    await sql`DELETE FROM pascal.files WHERE kind = ${kind} AND id = ${id}`
  }

  async list(kind: string): Promise<string[]> {
    const sql = await connectPostgres(this.url)
    const rows = await sql`SELECT id FROM pascal.files WHERE kind = ${kind} ORDER BY id`
    return rows.map((row) => row.id as string)
  }
}

/** Immutable artifacts in Postgres, checked like the ones on disk. */
export class PostgresArtifactStore {
  private readonly files: PostgresFiles

  constructor(url: string) {
    this.files = new PostgresFiles(url)
  }

  async put(sha256: string, bytes: ArrayBuffer | Uint8Array): Promise<void> {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
    if (createHash('sha256').update(data).digest('hex') !== sha256)
      throw new Error('Artifact hash mismatch')
    if (await this.files.stamp('artifact', sha256)) return
    await this.files.write('artifact', sha256, data)
  }

  read(sha256: string): Promise<Uint8Array | null> {
    return this.files.read('artifact', sha256)
  }
}
