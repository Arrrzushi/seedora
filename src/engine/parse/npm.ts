import { LockfileError, type PackageJson, type ParsedLock } from '../types.ts'
import { addDirect, inferDirect, isRecord, requested, stringMap, touch } from './shared.ts'

interface Entry {
  name: string
  version: string
  wants: Record<string, string>
  platform: boolean
  dev: boolean
  /** Path this entry points at, for workspace links. */
  link: string | null
}

const MODULES = 'node_modules/'

function nameFromPath(path: string): string {
  return path.slice(path.lastIndexOf(MODULES) + MODULES.length)
}

/** npm finds a package by looking in node_modules here, then in each folder above. */
function resolve(entries: Map<string, Entry>, from: string, name: string): string | null {
  let dir = from
  for (;;) {
    const path = dir === '' ? MODULES + name : `${dir}/${MODULES}${name}`
    if (entries.has(path)) return path
    if (dir === '') return null
    const cut = dir.lastIndexOf('/')
    dir = cut === -1 ? '' : dir.slice(0, cut)
  }
}

function requiredPeers(item: Record<string, unknown>): Record<string, string> {
  const meta = isRecord(item.peerDependenciesMeta) ? item.peerDependenciesMeta : {}
  return Object.fromEntries(
    Object.entries(stringMap(item.peerDependencies)).filter(([name]) => {
      const rule = meta[name]
      return !(isRecord(rule) && rule.optional === true)
    }),
  )
}

/** v2 and v3 list every installed folder by path. */
function readPackages(packages: Record<string, unknown>): Map<string, Entry> {
  const entries = new Map<string, Entry>()
  for (const [path, item] of Object.entries(packages)) {
    if (!isRecord(item) || !path.includes(MODULES)) continue
    const limited = Array.isArray(item.os) || Array.isArray(item.cpu) || Array.isArray(item.libc)
    entries.set(path, {
      name: typeof item.name === 'string' ? item.name : nameFromPath(path),
      version: typeof item.version === 'string' ? item.version : 'unknown',
      wants: { ...requiredPeers(item), ...stringMap(item.optionalDependencies), ...stringMap(item.dependencies) },
      platform: limited && item.optional === true,
      dev: item.dev === true,
      link: item.link === true && typeof item.resolved === 'string' ? item.resolved : null,
    })
  }
  return entries
}

/** v1 nests packages inside each other instead. Flatten it to the same paths. */
function readNested(deps: Record<string, unknown>, parent: string, entries: Map<string, Entry>): void {
  for (const [name, item] of Object.entries(deps)) {
    if (!isRecord(item)) continue
    const path = parent === '' ? MODULES + name : `${parent}/${MODULES}${name}`
    let version = typeof item.version === 'string' ? item.version : 'unknown'
    let realName = name
    const alias = /^npm:(@?[^@]+)@(.+)$/.exec(version)
    if (alias) [realName, version] = [alias[1]!, alias[2]!]
    entries.set(path, {
      name: realName,
      version,
      wants: stringMap(item.requires),
      platform: false,
      dev: item.dev === true,
      link: version.startsWith('file:') && !version.endsWith('.tgz') ? version : null,
    })
    if (isRecord(item.dependencies)) readNested(item.dependencies, path, entries)
  }
}

export function parseNpm(json: Record<string, unknown>, manifest: PackageJson | null): ParsedLock {
  const version = typeof json.lockfileVersion === 'number' ? json.lockfileVersion : 1
  const lock: ParsedLock = {
    kind: 'npm',
    format: `npm lockfile v${version}`,
    appName: typeof json.name === 'string' && json.name ? json.name : (manifest?.name ?? null),
    packages: new Map(),
    direct: new Map(),
    knowsDev: true,
    inferredDirect: false,
    topLevelOnly: false,
  }

  const flat = isRecord(json.packages) ? json.packages : null
  const entries = flat ? readPackages(flat) : new Map<string, Entry>()
  if (!flat) {
    if (!isRecord(json.dependencies)) {
      throw new LockfileError(
        'This npm lockfile has no packages in it.',
        'Run npm install in the project first, then drop the new package-lock.json here.',
      )
    }
    readNested(json.dependencies, '', entries)
  }

  const idOf = (entry: Entry) => `${entry.name}@${entry.version}`
  for (const [path, entry] of entries) {
    if (entry.link) continue
    const pkg = touch(lock.packages, entry.name, entry.version)
    // A package that is also installed for real somewhere is not only a platform build.
    pkg.platform = entry.platform
    for (const name of Object.keys(entry.wants)) {
      const found = entries.get(resolve(entries, path, name) ?? '')
      if (found && !found.link) pkg.deps.add(idOf(found))
    }
  }

  const ask = (from: string, name: string, dev: boolean) => {
    const found = entries.get(resolve(entries, from, name) ?? '')
    if (found && !found.link) addDirect(lock.direct, idOf(found), dev)
  }

  if (flat) {
    // The app itself is "". Workspaces are folders outside node_modules, and count as the app too.
    for (const [path, item] of Object.entries(flat)) {
      if (path.includes(MODULES) || !isRecord(item)) continue
      for (const want of requested(item)) ask(path, want.name, want.dev)
      for (const name of Object.keys(requiredPeers(item))) ask(path, name, false)
    }
  } else if (manifest) {
    for (const want of requested(manifest)) ask('', want.name, want.dev)
  }
  if (lock.direct.size === 0) {
    const devIds = new Set([...entries.values()].filter((entry) => entry.dev).map(idOf))
    inferDirect(lock, devIds)
    lock.inferredDirect = true
  }
  return lock
}
