import type { PackageJson, ParsedLock } from '../types.ts'
import { addDirect, inferDirect, isRecord, requested, splitAt, stringMap, touch } from './shared.ts'

function emptyLock(format: string, manifest: PackageJson | null): ParsedLock {
  return {
    kind: 'yarn',
    format,
    appName: manifest?.name ?? null,
    packages: new Map(),
    direct: new Map(),
    knowsDev: manifest !== null,
    inferredDirect: false,
    topLevelOnly: false,
  }
}

interface ClassicEntry {
  patterns: string[]
  version: string
  wants: [name: string, range: string][]
}

const unquote = (text: string) => (text.startsWith('"') ? text.slice(1, -1) : text)

/** yarn v1 has its own format that only looks like YAML, so it gets its own small reader. */
function readClassic(text: string): ClassicEntry[] {
  const entries: ClassicEntry[] = []
  let entry: ClassicEntry | null = null
  let inDeps = false
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '' || line.startsWith('#')) continue
    const indent = line.length - line.trimStart().length
    const body = line.trim()
    if (indent === 0) {
      const patterns = body.replace(/:$/, '').split(',').map((part) => unquote(part.trim()))
      entry = { patterns, version: '', wants: [] }
      entries.push(entry)
      inDeps = false
    } else if (entry && indent === 2) {
      inDeps = body === 'dependencies:' || body === 'optionalDependencies:'
      if (body.startsWith('version ')) entry.version = unquote(body.slice(8).trim())
    } else if (entry && inDeps) {
      const pair = /^("[^"]+"|\S+)\s+(.+)$/.exec(body)
      if (pair) entry.wants.push([unquote(pair[1]!), unquote(pair[2]!)])
    }
  }
  return entries
}

/** `foo@npm:bar@^1` installs bar under the name foo. The people behind bar are the ones that matter. */
function realName(pattern: string): string {
  const [name, range] = splitAt(pattern)
  return range.startsWith('npm:') && range.indexOf('@', 5) > 0 ? splitAt(range.slice(4))[0] : name
}

export function parseYarnClassic(text: string, manifest: PackageJson | null): ParsedLock {
  const lock = emptyLock('yarn v1 lockfile', manifest)
  const entries = readClassic(text)
  const byPattern = new Map<string, string>()
  for (const entry of entries) {
    const pkg = touch(lock.packages, realName(entry.patterns[0]!), entry.version)
    for (const pattern of entry.patterns) byPattern.set(pattern, pkg.id)
  }
  for (const entry of entries) {
    const pkg = lock.packages.get(byPattern.get(entry.patterns[0]!)!)!
    for (const [name, range] of entry.wants) {
      const id = byPattern.get(`${name}@${range}`)
      if (id) pkg.deps.add(id)
    }
  }
  if (manifest) {
    for (const want of requested(manifest)) {
      const id = byPattern.get(`${want.name}@${want.range}`)
      if (id) addDirect(lock.direct, id, want.dev)
    }
  }
  if (lock.direct.size === 0) {
    inferDirect(lock)
    lock.inferredDirect = true
    lock.knowsDev = false
  }
  return lock
}

export function parseYarnBerry(doc: Record<string, unknown>, manifest: PackageJson | null): ParsedLock {
  const lock = emptyLock('yarn lockfile (v2 or later)', manifest)
  const byPattern = new Map<string, string>()
  const own: Record<string, unknown>[] = []
  const bodies: [id: string, body: Record<string, unknown>][] = []

  for (const [key, body] of Object.entries(doc)) {
    if (key === '__metadata' || !isRecord(body)) continue
    const resolution = typeof body.resolution === 'string' ? body.resolution : key
    const [name, locator] = splitAt(resolution)
    if (locator.startsWith('workspace:')) {
      own.push(body)
      if (locator === 'workspace:.' && !lock.appName) lock.appName = name
      continue
    }
    const pkg = touch(lock.packages, name, String(body.version))
    pkg.platform = typeof body.conditions === 'string'
    bodies.push([pkg.id, body])
    for (const pattern of key.split(/,\s*/)) byPattern.set(pattern, pkg.id)
  }

  const find = (name: string, range: string): string | undefined =>
    byPattern.get(`${name}@${range}`) ??
    byPattern.get(`${name}@npm:${range}`) ??
    // Yarn patches a few packages itself and writes them as patch:name@range#...
    [...byPattern].find(([pattern]) => pattern.startsWith(`${name}@patch:${name}@`))?.[1]

  for (const [id, body] of bodies) {
    for (const [name, range] of Object.entries(stringMap(body.dependencies))) {
      const dep = find(name, range)
      if (dep && dep !== id) lock.packages.get(id)!.deps.add(dep)
    }
  }

  const devNames = new Set(manifest ? requested(manifest).filter((want) => want.dev).map((want) => want.name) : [])
  for (const body of own) {
    for (const [name, range] of Object.entries(stringMap(body.dependencies))) {
      const id = find(name, range)
      if (id) addDirect(lock.direct, id, devNames.has(name))
    }
  }
  if (lock.direct.size === 0) {
    inferDirect(lock)
    lock.inferredDirect = true
  }
  return lock
}
