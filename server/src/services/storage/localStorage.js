import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

// Files on the local disk: development and tests only (see index.js).
export function createLocalStorage({ rootDir }) {
  const root = path.resolve(rootDir)

  // Keys are made by the server, but a path must still never leave the root.
  function pathFor(key) {
    const full = path.resolve(root, key)
    if (!full.startsWith(root)) throw new Error('Storage key escapes the storage folder.')
    return full
  }

  return {
    name: 'local',
    async put(key, bytes) {
      const full = pathFor(key)
      await mkdir(path.dirname(full), { recursive: true })
      // 'wx': never overwrite an existing file, like the Supabase driver.
      await writeFile(full, bytes, { flag: 'wx' })
    },
    async read(key) {
      return readFile(pathFor(key))
    },
    // Already gone counts as done: deleting twice must not fail.
    async remove(key) {
      await rm(pathFor(key), { force: true })
    },
  }
}
