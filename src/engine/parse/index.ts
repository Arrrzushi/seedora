import { LockfileError, type PackageJson, type ParsedLock, type SourceFile } from '../types.ts'
import { parseNpm } from './npm.ts'
import { parsePnpm } from './pnpm.ts'
import { addDirect, isRecord, requested, touch } from './shared.ts'
import { parseYarnBerry, parseYarnClassic } from './yarn.ts'

type Shape = 'npm' | 'pnpm' | 'yarn-classic' | 'yarn-berry' | 'manifest'

/** Files get renamed, so what is inside decides. */
function detect(file: SourceFile): Shape {
  const head = file.text.trimStart()
  if (head.startsWith('{')) {
    return /"(lockfileVersion|requires)"\s*:/.test(head.slice(0, 2000)) ? 'npm' : 'manifest'
  }
  if (/^# yarn lockfile v1/m.test(head.slice(0, 500))) return 'yarn-classic'
  if (/^__metadata:/m.test(head)) return 'yarn-berry'
  if (/^lockfileVersion:/m.test(head)) return 'pnpm'
  throw new LockfileError(
    `${file.name} is not a file Seedora can read.`,
    'It reads package-lock.json, pnpm-lock.yaml, yarn.lock and package.json.',
  )
}

function readJson(file: SourceFile): Record<string, unknown> {
  let value: unknown
  try {
    value = JSON.parse(file.text)
  } catch {
    throw new LockfileError(
      `${file.name} is not valid JSON.`,
      'It may be cut off, or hold merge conflict markers. Run an install to rewrite it, then try again.',
    )
  }
  if (!isRecord(value)) {
    throw new LockfileError(`${file.name} does not look like a package file.`, 'Drop a package-lock.json or package.json.')
  }
  return value
}

/** The YAML reader is only fetched when a file needs it. */
async function readYaml(file: SourceFile): Promise<Record<string, unknown>> {
  const { loadAll } = await import('js-yaml')
  let docs: unknown[]
  try {
    docs = loadAll(file.text)
  } catch {
    throw new LockfileError(
      `${file.name} is not valid YAML.`,
      'It may be cut off, or hold merge conflict markers. Run an install to rewrite it, then try again.',
    )
  }
  // Newer pnpm can write two documents in one file. The project is the one with more packages.
  const size = (doc: Record<string, unknown>) => (isRecord(doc.packages) ? Object.keys(doc.packages).length : 0)
  const best = docs.filter(isRecord).sort((a, b) => size(b) - size(a))[0]
  if (!best) throw new LockfileError(`${file.name} is empty.`, 'Run an install in the project, then try again.')
  return best
}

function parseManifest(manifest: PackageJson): ParsedLock {
  const lock: ParsedLock = {
    kind: 'package.json',
    format: 'package.json',
    appName: manifest.name ?? null,
    packages: new Map(),
    direct: new Map(),
    knowsDev: true,
    inferredDirect: false,
    topLevelOnly: true,
  }
  for (const want of requested(manifest)) {
    if (/^(file|link|workspace|portal):/.test(want.range)) continue
    addDirect(lock.direct, touch(lock.packages, want.name, want.range).id, want.dev)
  }
  return lock
}

/**
 * Reads one lockfile. A package.json dropped alongside it fills in what some
 * lockfiles leave out: the app's name, and which packages are dev tools.
 */
export async function parseFiles(files: SourceFile[]): Promise<ParsedLock> {
  const shaped = files.map((file) => ({ file, shape: detect(file) }))
  const manifestFile = shaped.find((item) => item.shape === 'manifest')
  const lockFile = shaped.find((item) => item.shape !== 'manifest')
  const manifest = manifestFile ? (readJson(manifestFile.file) as PackageJson) : null

  let lock: ParsedLock
  if (!lockFile) {
    if (!manifest) throw new LockfileError('There was no file to read.', 'Choose a lockfile to begin.')
    lock = parseManifest(manifest)
  } else if (lockFile.shape === 'npm') {
    lock = parseNpm(readJson(lockFile.file), manifest)
  } else if (lockFile.shape === 'yarn-classic') {
    lock = parseYarnClassic(lockFile.file.text, manifest)
  } else {
    const doc = await readYaml(lockFile.file)
    lock = lockFile.shape === 'pnpm' ? parsePnpm(doc, manifest?.name ?? null) : parseYarnBerry(doc, manifest)
  }

  if (lock.packages.size === 0 || lock.direct.size === 0) {
    const name = (lockFile ?? manifestFile)!.file.name
    throw new LockfileError(
      `${name} lists no packages.`,
      'That app stands on nothing but its own code. Try a file from a project with dependencies.',
    )
  }
  return lock
}
