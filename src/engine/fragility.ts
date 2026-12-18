/** What the public npm registry says about a package. */
export interface RegistryInfo {
  /** `missing` means npm has no such public package, which is normal for private ones. */
  status: 'ok' | 'missing' | 'failed'
  maintainers: number
  /** When the newest version came out, in milliseconds, or null when npm does not say. */
  published: number | null
  latest: string
  funding: string | null
  deprecated: boolean
  /** Weekly downloads, or null when that lookup did not work. */
  downloads: number | null
}

/** Asking npm is not the same as hearing back. Nothing may be said about people until it has answered for some. */
export function hasAnswers(registry: ReadonlyMap<string, RegistryInfo>): boolean {
  for (const info of registry.values()) if (info.status !== 'failed') return true
  return false
}

export interface Fragility {
  /** 0 is well held, 1 is barely held. */
  score: number
  hands: number
  /** Null when npm gave no answer. */
  quiet: number | null
  eyes: number | null
}

export const WEIGHTS = { hands: 0.5, quiet: 0.35, eyes: 0.15 }
export const FRAGILE_FROM = 0.6

const YEAR = 365.25 * 24 * 3600 * 1000

export function yearsSince(then: number, now: number): number {
  return Math.max(0, (now - then) / YEAR)
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/**
 * Three public signs, each from 0 to 1:
 *   hands  how few accounts can publish it (1 account is 1, 2 is 0.6, 6 or more is 0)
 *   quiet  how long since a release (1 year or less is 0, 5 years or more is 1)
 *   eyes   how few people use it and would notice (10 million a week is 0, 1,000 is 1)
 * A sign npm gives no answer for is left out, and the others share its weight.
 */
export function fragilityOf(info: RegistryInfo | undefined, now: number): Fragility | null {
  if (!info || info.status !== 'ok') return null
  const hands = [1, 1, 0.6, 0.4, 0.25, 0.1][info.maintainers] ?? 0
  const quiet = info.published === null ? null : clamp((yearsSince(info.published, now) - 1) / 4)
  const eyes = info.downloads === null ? null : clamp((7 - Math.log10(Math.max(1, info.downloads))) / 4)

  let total = WEIGHTS.hands * hands
  let weight = WEIGHTS.hands
  if (quiet !== null) {
    total += WEIGHTS.quiet * quiet
    weight += WEIGHTS.quiet
  }
  if (eyes !== null) {
    total += WEIGHTS.eyes * eyes
    weight += WEIGHTS.eyes
  }
  const score = total / weight
  // A package its own authors have retired is fragile whatever else is true.
  return { score: info.deprecated ? Math.max(score, 0.9) : score, hands, quiet, eyes }
}
