import type { PackageJson, ParsedLock, RawPackage } from '../types.ts'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function stringMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {}
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string' || typeof item === 'number') out[key] = String(item)
  }
  return out
}

/** Splits `name@rest`, keeping the @ of a scope. */
export function splitAt(text: string): [name: string, rest: string] {
  const at = text.indexOf('@', 1)
  return at === -1 ? [text, ''] : [text.slice(0, at), text.slice(at + 1)]
}

/** Adds a package, or returns the one already there. Peer variants and nested copies fold into one. */
export function touch(packages: Map<string, RawPackage>, name: string, version: string): RawPackage {
  const id = `${name}@${version}`
  let found = packages.get(id)
  if (!found) {
    found = { id, name, version, deps: new Set(), platform: false }
    packages.set(id, found)
  }
  return found
}

/** A package counts as shipped if anything asks for it outside devDependencies. */
export function addDirect(direct: Map<string, boolean>, id: string, dev: boolean): void {
  direct.set(id, (direct.get(id) ?? true) && dev)
}

/** Packages nobody else in the file depends on must have been asked for by the app. */
export function inferDirect(lock: ParsedLock, devIds?: Set<string>): void {
  const needed = new Set<string>()
  for (const pkg of lock.packages.values()) {
    for (const dep of pkg.deps) if (dep !== pkg.id) needed.add(dep)
  }
  for (const id of lock.packages.keys()) {
    if (!needed.has(id)) addDirect(lock.direct, id, devIds?.has(id) ?? false)
  }
}

export function requested(json: PackageJson): { name: string; range: string; dev: boolean }[] {
  const ship = { ...stringMap(json.dependencies), ...stringMap(json.optionalDependencies) }
  const dev = stringMap(json.devDependencies)
  return [
    ...Object.entries(ship).map(([name, range]) => ({ name, range, dev: false })),
    ...Object.entries(dev)
      .filter(([name]) => !(name in ship))
      .map(([name, range]) => ({ name, range, dev: true })),
  ]
}
