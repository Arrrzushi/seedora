import type { RegistryInfo } from '../engine/fragility.ts'
import type { Cache } from './lookup.ts'

const STORE = 'npm'
const KEEP_FOR = 3 * 24 * 3600 * 1000

interface Saved {
  info: RegistryInfo
  at: number
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

async function open(): Promise<IDBDatabase> {
  const request = indexedDB.open('seedora', 1)
  request.onupgradeneeded = () => request.result.createObjectStore(STORE)
  return done(request)
}

/** Keeps npm answers on this device for three days. Works without it, for example in private windows. */
export function browserCache(): Cache {
  const ready = open().catch(() => null)
  return {
    async read(names) {
      const found = new Map<string, RegistryInfo>()
      const db = await ready
      if (!db) return found
      try {
        const store = db.transaction(STORE).objectStore(STORE)
        const oldest = Date.now() - KEEP_FOR
        await Promise.all(
          names.map(async (name) => {
            const saved = (await done(store.get(name))) as Saved | undefined
            if (saved && saved.at > oldest) found.set(name, saved.info)
          }),
        )
      } catch {
        // A cache that cannot be read is the same as an empty one.
      }
      return found
    },
    write(name, info) {
      void ready.then((db) => {
        try {
          db?.transaction(STORE, 'readwrite').objectStore(STORE).put({ info, at: Date.now() } satisfies Saved, name)
        } catch {
          // Storage can be full. The answer is still on screen.
        }
      })
    },
  }
}
