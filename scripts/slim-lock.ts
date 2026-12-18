/** Drops the parts of an npm lockfile the app never reads: hashes, download links, licences. */
const KEEP = new Set([
  'name', 'version', 'link', 'dev', 'optional', 'os', 'cpu', 'libc',
  'dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta',
])

export function slimLock(text: string): string {
  const lock = JSON.parse(text) as { name: string; lockfileVersion: number; packages: Record<string, Record<string, unknown>> }
  const packages = Object.fromEntries(
    Object.entries(lock.packages).map(([path, entry]) => [
      path,
      Object.fromEntries(Object.entries(entry).filter(([key]) => KEEP.has(key) || (key === 'resolved' && entry.link))),
    ]),
  )
  return JSON.stringify({ name: lock.name, lockfileVersion: lock.lockfileVersion, packages })
}
