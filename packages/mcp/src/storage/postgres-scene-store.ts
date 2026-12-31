import { connectPostgres, type PostgresClient } from './postgres'
import {
  assertValidName,
  DEFAULT_LIST_LIMIT,
  editorUrlForScene,
  hashGraphJson,
  parseGraph,
  resolveMaxSceneBytes,
  type SceneRow,
} from './scene-record'
import { generateSlug, isValidSlug, sanitizeSlug } from './slug'
import {
  type SceneDeleteResult,
  SceneInvalidError,
  type SceneListOptions,
  type SceneMeta,
  type SceneMutateOptions,
  SceneNotFoundError,
  type SceneSaveOptions,
  type SceneStore,
  SceneTooLargeError,
  SceneVersionConflictError,
  type SceneVersionStamp,
  type SceneWithGraph,
} from './types'

const UNIQUE_VIOLATION = '23505'

type MetaRow = Omit<SceneRow, 'graph_json'>

function toMeta(row: MetaRow): SceneMeta {
  const editorUrl = editorUrlForScene(row.id)
  return {
    id: row.id,
    name: row.name,
    projectId: row.project_id,
    ownerId: row.owner_id,
    thumbnailUrl: row.thumbnail_url,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sizeBytes: row.size_bytes,
    nodeCount: row.node_count,
    editorUrl,
    url: editorUrl,
    published: true,
  }
}

function checkVersion(id: string, current: number, expected: number | undefined): void {
  if (expected !== undefined && current !== expected)
    throw new SceneVersionConflictError(
      `Scene "${id}" version mismatch: expected ${expected}, got ${current}`,
    )
}

/**
 * Scenes in Postgres, for an editor on a host whose disk does not last. It keeps the current
 * version of each scene only: an autosaved history would fill a small free database.
 */
export class PostgresSceneStore implements SceneStore {
  readonly backend = 'postgres' as const
  private readonly maxSceneBytes: number

  constructor(
    private readonly url: string,
    opts: { env?: NodeJS.ProcessEnv; maxSceneBytes?: number } = {},
  ) {
    this.maxSceneBytes = resolveMaxSceneBytes(opts.env ?? process.env, opts.maxSceneBytes)
  }

  private sql(): Promise<PostgresClient> {
    return connectPostgres(this.url)
  }

  async save(opts: SceneSaveOptions): Promise<SceneMeta> {
    assertValidName(opts.name)
    if (!opts.graph || typeof opts.graph !== 'object')
      throw new SceneInvalidError('graph is required')
    const id = opts.id ? sanitizeSlug(opts.id) : generateSlug()
    if (!isValidSlug(id))
      throw new SceneInvalidError(`Invalid scene id after sanitization: "${id}"`)
    const graphJson = JSON.stringify(opts.graph)
    const sizeBytes = Buffer.byteLength(graphJson, 'utf8')
    if (sizeBytes > this.maxSceneBytes)
      throw new SceneTooLargeError(
        `Scene "${id}" is ${sizeBytes} bytes, exceeds cap of ${this.maxSceneBytes} bytes`,
      )

    const sql = await this.sql()
    try {
      return await sql.begin(async (tx) => {
        const [existing] = await tx<SceneRow[]>`
          SELECT * FROM pascal.scenes WHERE id = ${id} FOR UPDATE`
        if (existing && opts.expectedVersion === undefined)
          throw new SceneInvalidError(
            `Scene with id "${id}" already exists. Pass a different id or provide expectedVersion to overwrite.`,
          )
        checkVersion(id, existing?.version ?? 0, opts.expectedVersion)
        const now = new Date().toISOString()
        const row: SceneRow = {
          id,
          name: opts.name,
          project_id: opts.projectId ?? existing?.project_id ?? null,
          owner_id: opts.ownerId ?? existing?.owner_id ?? null,
          thumbnail_url: opts.thumbnailUrl ?? existing?.thumbnail_url ?? null,
          version: (existing?.version ?? 0) + 1,
          created_at: existing?.created_at ?? now,
          updated_at: now,
          size_bytes: sizeBytes,
          node_count: Object.keys(opts.graph.nodes ?? {}).length,
          graph_json: graphJson,
        }
        if (existing) await tx`UPDATE pascal.scenes SET ${tx({ ...row })} WHERE id = ${id}`
        else await tx`INSERT INTO pascal.scenes ${tx({ ...row })}`
        return { ...toMeta(row), graphHash: hashGraphJson(graphJson) }
      })
    } catch (error) {
      // Two devices made the same new scene at once; the second one lost.
      if ((error as { code?: string }).code === UNIQUE_VIOLATION)
        throw new SceneVersionConflictError(`Scene "${id}" was just created elsewhere`)
      throw error
    }
  }

  async load(id: string): Promise<SceneWithGraph | null> {
    const sql = await this.sql()
    const [row] = await sql<SceneRow[]>`
      SELECT * FROM pascal.scenes WHERE id = ${sanitizeSlug(id)}`
    if (!row) return null
    return {
      ...toMeta(row),
      graphHash: hashGraphJson(row.graph_json),
      graph: parseGraph(row.graph_json, row.id),
    }
  }

  async getSceneVersion(id: string): Promise<SceneVersionStamp | null> {
    const sql = await this.sql()
    const [row] = await sql<Pick<SceneRow, 'version' | 'updated_at'>[]>`
      SELECT version, updated_at FROM pascal.scenes WHERE id = ${sanitizeSlug(id)}`
    return row ? { version: row.version, updatedAt: row.updated_at } : null
  }

  async list(opts: SceneListOptions = {}): Promise<SceneMeta[]> {
    const requested = opts.limit ?? DEFAULT_LIST_LIMIT
    const limit = Number.isInteger(requested) && requested >= 0 ? requested : 0
    const sql = await this.sql()
    const rows = await sql<MetaRow[]>`
      SELECT id, name, project_id, owner_id, thumbnail_url, version, created_at, updated_at,
             size_bytes, node_count
        FROM pascal.scenes
       WHERE TRUE
         ${opts.projectId === undefined ? sql`` : sql`AND project_id = ${opts.projectId}`}
         ${opts.ownerId === undefined ? sql`` : sql`AND owner_id = ${opts.ownerId}`}
       ORDER BY updated_at DESC, id ASC
       LIMIT ${limit}`
    return rows.map(toMeta)
  }

  async delete(id: string, opts: SceneMutateOptions = {}): Promise<SceneDeleteResult> {
    const safeId = sanitizeSlug(id)
    const sql = await this.sql()
    return sql.begin(async (tx) => {
      const [existing] = await tx<Pick<SceneRow, 'version'>[]>`
        SELECT version FROM pascal.scenes WHERE id = ${safeId} FOR UPDATE`
      if (!existing) return { deleted: false, hidden: false }
      checkVersion(safeId, existing.version, opts.expectedVersion)
      await tx`DELETE FROM pascal.scenes WHERE id = ${safeId}`
      return { deleted: true, hidden: false }
    })
  }

  async rename(id: string, newName: string, opts: SceneMutateOptions = {}): Promise<SceneMeta> {
    assertValidName(newName)
    const safeId = sanitizeSlug(id)
    const sql = await this.sql()
    return sql.begin(async (tx) => {
      const [existing] = await tx<SceneRow[]>`
        SELECT * FROM pascal.scenes WHERE id = ${safeId} FOR UPDATE`
      if (!existing) throw new SceneNotFoundError(`Scene "${safeId}" not found`)
      checkVersion(safeId, existing.version, opts.expectedVersion)
      const row = {
        ...existing,
        name: newName,
        version: existing.version + 1,
        updated_at: new Date().toISOString(),
      }
      await tx`
        UPDATE pascal.scenes
           SET name = ${row.name}, version = ${row.version}, updated_at = ${row.updated_at}
         WHERE id = ${safeId}`
      return { ...toMeta(row), graphHash: hashGraphJson(row.graph_json) }
    })
  }
}
