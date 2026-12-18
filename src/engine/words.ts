import { yearsSince, type RegistryInfo } from './fragility.ts'
import type { Holding, Payee } from './plan.ts'

export const count = (value: number, one: string, many = `${one}s`) =>
  `${value.toLocaleString('en-US')} ${value === 1 ? one : many}`

export function percent(share: number): string {
  if (share > 0 && share < 0.01) return 'under 1%'
  return `${Math.round(share * 100)}%`
}

export function money(cents: number, currency: string): string {
  return (cents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  })
}

export function shortNumber(value: number): string {
  return value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: value < 1e7 ? 1 : 0 })
}

export function ago(then: number, now: number): string {
  const years = yearsSince(then, now)
  if (years >= 1.5) return `${Math.round(years)} years ago`
  if (years >= 1) return 'a year ago'
  const months = Math.round(years * 12)
  if (months >= 2) return `${months} months ago`
  return months === 1 ? 'a month ago' : 'this month'
}

/** What rests on a package. */
export function loadWords(item: Pick<Holding, 'load' | 'share' | 'direct'>): string {
  if (item.load === 0) return 'Only your app uses it.'
  return `${count(item.load, 'package')} ${item.load === 1 ? 'rests' : 'rest'} on it, ${percent(item.share)} of the tree.`
}

/** Who holds a package up. One sentence each, only for what npm actually said. */
export function handsWords(info: RegistryInfo, now: number): string[] {
  if (info.status === 'missing') return ['npm has no public package by this name, so it is left out of the split.']
  if (info.status === 'failed') return ['npm did not answer for this one.']
  const words: string[] = []
  if (info.deprecated) words.push('Its authors have marked it deprecated.')
  words.push(
    info.maintainers === 1
      ? 'One person can publish it.'
      : info.maintainers === 0
        ? 'npm lists nobody who can publish it.'
        : `${info.maintainers} people can publish it.`,
  )
  if (info.published !== null) words.push(`Last release ${ago(info.published, now)}.`)
  return words
}

/** Why a payee gets its share, from its heaviest package. */
export function payeeWords(payee: Payee, now: number): string {
  const top = payee.holdings[0]!
  const parts: string[] = []
  if (payee.holdings.length > 1) parts.push(`Covers ${payee.holdings.length} of your packages. The heaviest is ${top.name}.`)
  parts.push(loadWords(top))
  if (top.info) parts.push(...handsWords(top.info, now))
  return parts.join(' ')
}
