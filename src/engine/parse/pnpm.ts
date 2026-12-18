import { LockfileError, type ParsedLock } from '../types.ts'
import { addDirect, isRecord, splitAt, stringMap, touch } from './shared.ts'

/**
 * pnpm has changed how it writes a package three times:
 *   v5  /name/1.0.0_peer@2.0.0
 *   v6  /name@1.0.0(peer@2.0.0)
 *   v9  name@1.0.0(peer@2.0.0)
 * The peer part only says which copy it is, so it is dropped.
 */
function readKey(key: string, major: number): [name: string, version: string] {
  let text = key.startsWith('/') ? key.slice(1) : key
  const paren = text.indexOf('(')
  if (paren !== -1) text = text.slice(0, paren)
  if (major >= 6) return splitAt(text)
  const slash = text.lastIndexOf('/')
  const peer = text.indexOf('_', slash)
  return [text.slice(0, slash), peer === -1 ? text.slice(slash + 1) : text.slice(slash + 1, peer)]
}

function readRef(name: string, ref: string, major: number): string | null {
  if (ref.startsWith('link:') || ref.startsWith('workspace:')) return null
  if (ref.startsWith('/')) return readKey(ref, major).join('@')
  const paren = ref.indexOf('(')
  const bare = paren === -1 ? ref : ref.slice(0, paren)
  if (major >= 6) {
    // An aliased package is written as the full name it really points to.
    return /^@?[a-z0-9][^:/@]*(\/[^:@]+)?@/i.test(bare) ? bare : `${name}@${bare}`
  }
  return `${name}@${bare.split('_')[0]}`
}

function refs(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([name, item]) => {
      const version = isRecord(item) ? item.version : item
      return typeof version === 'string' || typeof version === 'number' ? [[name, String(version)]] : []
    }),
  )
}

export function parsePnpm(doc: Record<string, unknown>, appName: string | null): ParsedLock {
  const major = Number.parseInt(String(doc.lockfileVersion), 10)
  const info = isRecord(doc.packages) ? doc.packages : {}
  const graph = isRecord(doc.snapshots) ? doc.snapshots : info
  const lock: ParsedLock = {
    kind: 'pnpm',
    format: `pnpm lockfile v${String(doc.lockfileVersion)}`,
    appName,
    packages: new Map(),
    direct: new Map(),
    knowsDev: true,
    inferredDirect: false,
    topLevelOnly: false,
  }

  for (const [key, item] of Object.entries(graph)) {
    const [name, version] = readKey(key, major)
    if (!name || !version) continue
    const pkg = touch(lock.packages, name, version)
    const body = isRecord(item) ? item : {}
    const about = info[key.replace(/\(.*$/, '')] ?? item
    const limited = isRecord(about) && (Array.isArray(about.os) || Array.isArray(about.cpu) || Array.isArray(about.libc))
    pkg.platform = limited && body.optional === true
    const wants = { ...stringMap(body.optionalDependencies), ...stringMap(body.dependencies) }
    for (const [dep, ref] of Object.entries(wants)) {
      const id = readRef(dep, ref, major)
      if (id) pkg.deps.add(id)
    }
  }

  const importers = isRecord(doc.importers) ? Object.values(doc.importers) : [doc]
  for (const importer of importers) {
    if (!isRecord(importer)) continue
    const groups: [unknown, boolean][] = [
      [importer.dependencies, false],
      [importer.optionalDependencies, false],
      [importer.devDependencies, true],
    ]
    for (const [group, dev] of groups) {
      for (const [name, ref] of Object.entries(refs(group))) {
        const id = readRef(name, ref, major)
        if (id && lock.packages.has(id)) addDirect(lock.direct, id, dev)
      }
    }
  }
  if (lock.packages.size > 0 && lock.direct.size === 0) {
    throw new LockfileError(
      'This pnpm lockfile does not list what your app asks for.',
      'Run pnpm install in the project to refresh it, then try again.',
    )
  }
  return lock
}
