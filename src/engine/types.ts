export type LockKind = 'npm' | 'pnpm' | 'yarn' | 'package.json'

/** One installed package, at one version. `id` is always `name@version`. */
export interface RawPackage {
  id: string
  name: string
  version: string
  deps: Set<string>
  /** Optional build for a single operating system or processor. */
  platform: boolean
}

export interface ParsedLock {
  kind: LockKind
  /** The format and version, for example "npm lockfile v3". */
  format: string
  appName: string | null
  packages: Map<string, RawPackage>
  /** Packages the app asks for itself. The value is true when it is a dev dependency. */
  direct: Map<string, boolean>
  /** False when the file does not say which packages are dev tools. */
  knowsDev: boolean
  /** True when the direct packages had to be worked out rather than read. */
  inferredDirect: boolean
  /** True for a bare package.json, where nothing below the first layer is known. */
  topLevelOnly: boolean
}

export interface SourceFile {
  name: string
  text: string
}

export class LockfileError extends Error {
  readonly hint: string
  constructor(message: string, hint: string) {
    super(message)
    this.name = 'LockfileError'
    this.hint = hint
  }
}

export interface PackageJson {
  name?: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}
