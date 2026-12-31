import { postgresUrl } from './postgres'
import type { SceneStore } from './types'

export * from './disk-artifact-store'
export * from './postgres'
export * from './slug'
export * from './sqlite-scene-store'
export * from './types'

/**
 * Factory for Pascal's scene store: the Postgres database `postgresUrl` names, else local SQLite.
 *
 * SQLite uses the runtime's built-in driver. By default it writes to `~/.pascal/data/pascal.db`;
 * set `PASCAL_DB_PATH` for an exact file path or `PASCAL_DATA_DIR` for a directory containing
 * `pascal.db`.
 */
export async function createSceneStore(env?: NodeJS.ProcessEnv): Promise<SceneStore> {
  const url = postgresUrl(env)
  if (url) {
    const { PostgresSceneStore } = await import('./postgres-scene-store')
    return new PostgresSceneStore(url, { env })
  }
  const mod = await import('./sqlite-scene-store')
  return new mod.SqliteSceneStore({ env })
}
