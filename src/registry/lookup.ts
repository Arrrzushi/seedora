import type { RegistryInfo } from '../engine/fragility.ts'

export const REGISTRY = 'https://registry.npmjs.org'
export const DOWNLOADS = 'https://api.npmjs.org/downloads/point/last-week'

const AT_ONCE = 8
const TRIES = 3
/** The download counter turns people away sooner than the registry, so it gets fewer calls and more patience. */
const COUNTS_AT_ONCE = 2
const COUNTS_TRIES = 5
const BULK = 100

export interface Cache {
  read: (names: string[]) => Promise<Map<string, RegistryInfo>>
  write: (name: string, info: RegistryInfo) => void
}

export interface LookupOptions {
  signal?: AbortSignal
  cache?: Cache
  fetcher?: typeof fetch
  /** Called for every package as it is known, and again when its download count arrives. */
  onInfo: (name: string, info: RegistryInfo) => void
  /** Waits between tries. Tests pass a faster one. */
  pause?: (ms: number) => Promise<void>
}

const urlName = (name: string) => name.replace('/', '%2f')
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/** Only web links are kept. Registry text is written by strangers. */
export function readFunding(value: unknown): string | null {
  for (const item of Array.isArray(value) ? value : [value]) {
    const url = typeof item === 'object' && item !== null ? (item as { url?: unknown }).url : item
    if (typeof url !== 'string' || !URL.canParse(url)) continue
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href
  }
  return null
}

/** npm stamps the upload time into a temp file name, which saves fetching the whole history. */
function uploadTime(json: Record<string, unknown>): number | null {
  const internal = json._npmOperationalInternal as { tmp?: unknown } | undefined
  const stamp = typeof internal?.tmp === 'string' ? /_(\d{13})_/.exec(internal.tmp) : null
  return stamp ? Number(stamp[1]) : null
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values()
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      for (const item of queue) await work(item)
    }),
  )
}

/** Tries again when npm is busy. Gives up quietly: one bad answer must not stop the rest. */
function getter({ signal, fetcher = fetch, pause = sleep }: Pick<LookupOptions, 'signal' | 'fetcher' | 'pause'>, tries: number) {
  return async (url: string): Promise<{ status: number; json: unknown } | null> => {
    for (let attempt = 1; attempt <= tries; attempt++) {
      signal?.throwIfAborted()
      let wait = 400 * 3 ** (attempt - 1)
      try {
        const response = await fetcher(url, { signal })
        if (response.ok) return { status: response.status, json: await response.json() }
        if (response.status !== 429 && response.status < 500) return { status: response.status, json: null }
        const asked = Number(response.headers.get('retry-after'))
        if (asked > 0) wait = Math.min(asked, 20) * 1000
      } catch (error) {
        if (signal?.aborted) throw error
      }
      if (attempt < tries) await pause(wait)
    }
    return null
  }
}

/** Weekly downloads by name. Names npm will not count for are left out of the answer. */
export async function lookUpDownloads(
  names: string[],
  options: Pick<LookupOptions, 'signal' | 'fetcher' | 'pause'> & { onCount: (name: string, downloads: number | null) => void },
): Promise<void> {
  const get = getter(options, COUNTS_TRIES)
  // Plain names can be asked for a hundred at a time. Scoped ones cannot, so they go last.
  const plain = names.filter((name) => !name.startsWith('@'))
  const batches: string[][] = []
  for (let i = 0; i < plain.length; i += BULK) batches.push(plain.slice(i, i + BULK))
  for (const name of names) if (name.startsWith('@')) batches.push([name])
  await pool(batches, COUNTS_AT_ONCE, async (batch) => {
    const json = (await get(`${DOWNLOADS}/${batch.join(',')}`))?.json as
      | ({ downloads?: number } & Record<string, { downloads?: number } | null>)
      | null
      | undefined
    for (const name of batch) {
      const value = batch.length === 1 ? json?.downloads : json?.[name]?.downloads
      options.onCount(name, typeof value === 'number' ? value : null)
    }
  })
}

export async function lookUp(names: string[], options: LookupOptions): Promise<void> {
  const { cache, onInfo } = options
  const get = getter(options, TRIES)
  const known = new Map<string, RegistryInfo>()
  const tell = (name: string, info: RegistryInfo) => {
    known.set(name, info)
    onInfo(name, info)
  }

  const saved = (await cache?.read(names)) ?? new Map<string, RegistryInfo>()
  for (const [name, info] of saved) onInfo(name, info)
  const todo = names.filter((name) => !saved.has(name))

  await pool(todo, AT_ONCE, async (name) => {
    const base = { maintainers: 0, published: null, latest: '', funding: null, deprecated: false, downloads: null }
    const answer = await get(`${REGISTRY}/${urlName(name)}/latest`)
    if (!answer) return tell(name, { ...base, status: 'failed' })
    if (typeof answer.json !== 'object' || answer.json === null) return tell(name, { ...base, status: 'missing' })
    const json = answer.json as Record<string, unknown>
    const latest = typeof json.version === 'string' ? json.version : ''
    let published = uploadTime(json)
    if (published === null) {
      const full = await get(`${REGISTRY}/${urlName(name)}`)
      const time = (full?.json as { time?: Record<string, string> } | null)?.time?.[latest]
      published = time ? Date.parse(time) : null
    }
    tell(name, {
      status: 'ok',
      maintainers: Array.isArray(json.maintainers) ? json.maintainers.length : 0,
      published,
      latest,
      funding: readFunding(json.funding),
      deprecated: typeof json.deprecated === 'string' && json.deprecated !== '',
      downloads: null,
    })
  })

  await lookUpDownloads(
    todo.filter((name) => known.get(name)?.status === 'ok'),
    {
      ...options,
      onCount: (name, downloads) => {
        const info = { ...known.get(name)!, downloads }
        // An answer with a gap in it is worth asking for again, so only whole ones are kept.
        if (downloads === null) return
        tell(name, info)
        cache?.write(name, info)
      },
    },
  )
  for (const name of todo) {
    const info = known.get(name)
    if (info?.status === 'missing') cache?.write(name, info)
  }
}
