import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  DiskArtifactStore,
  PostgresArtifactStore,
  PostgresFiles,
  postgresUrl,
  resolveDefaultDatabasePath,
} from '@pascal-app/mcp/storage'

/** Small files the app keeps per scene, by the folder they lie in on disk. */
export type StoredFileKind = 'shares' | 'shared-artifacts' | 'thumbnails'

/** Where a file lies when the editor keeps its data on disk, beside the scene database. */
export const diskFile = (kind: StoredFileKind, id: string) =>
  join(dirname(resolveDefaultDatabasePath()), kind, id)

const unlessMissing = <T>(fallback: T) => {
  return (error: unknown): T => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    throw error
  }
}

const disk = {
  read: (kind: StoredFileKind, id: string): Promise<Uint8Array | null> =>
    readFile(diskFile(kind, id)).catch(unlessMissing(null)),
  /** Changes with every write; null while there is no such file. */
  stamp: (kind: StoredFileKind, id: string): Promise<string | null> =>
    stat(diskFile(kind, id))
      .then((info) => (info.isFile() ? `${info.ino}-${info.mtimeMs}-${info.size}` : null))
      .catch(unlessMissing(null)),
  write: async (kind: StoredFileKind, id: string, bytes: Uint8Array): Promise<void> => {
    const file = diskFile(kind, id)
    const temporary = `${file}.${randomUUID()}.tmp`
    await mkdir(dirname(file), { recursive: true })
    try {
      await writeFile(temporary, bytes)
      await rename(temporary, file)
    } finally {
      await rm(temporary, { force: true })
    }
  },
  remove: (kind: StoredFileKind, id: string): Promise<void> =>
    rm(diskFile(kind, id), { force: true }),
  list: (kind: StoredFileKind): Promise<string[]> =>
    readdir(dirname(diskFile(kind, '_')), { withFileTypes: true })
      .then((entries) => entries.filter((entry) => entry.isFile()).map((entry) => entry.name))
      .catch(unlessMissing<string[]>([])),
}

/** The app's files, in the same place as its scenes. */
export function storedFiles(): typeof disk {
  const url = postgresUrl()
  return url ? new PostgresFiles(url) : disk
}

export function artifactStore(): DiskArtifactStore | PostgresArtifactStore {
  const url = postgresUrl()
  return url ? new PostgresArtifactStore(url) : new DiskArtifactStore(resolveDefaultDatabasePath())
}
