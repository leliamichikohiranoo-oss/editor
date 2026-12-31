import { diskFile, storedFiles } from './stored-files'

function thumbnailName(id: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('Invalid scene id')
  return `${id}.webp`
}

export const thumbnailFile = (id: string): string => diskFile('thumbnails', thumbnailName(id))

export const writeSceneThumbnail = (id: string, bytes: Uint8Array): Promise<void> =>
  storedFiles().write('thumbnails', thumbnailName(id), bytes)

export const readSceneThumbnail = (id: string): Promise<Uint8Array | null> =>
  storedFiles().read('thumbnails', thumbnailName(id))

export async function sceneThumbnailUrl(id: string): Promise<string | null> {
  const stamp = await storedFiles().stamp('thumbnails', thumbnailName(id))
  return stamp && `/api/scenes/${id}/thumbnail?t=${stamp}`
}

export const deleteSceneThumbnail = (id: string): Promise<void> =>
  storedFiles().remove('thumbnails', thumbnailName(id))
