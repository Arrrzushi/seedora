import { FRAGILE_FROM, fragilityOf, type Fragility, type RegistryInfo } from './fragility.ts'
import { restingOn, type Graph } from './graph.ts'
import { splitBudget, type Split } from './split.ts'

/** One package by name. Two installed versions of semver are still the same people. */
export interface Holding {
  name: string
  nodes: number[]
  versions: string[]
  ships: boolean
  direct: boolean
  load: number
  /** Part of the tree that rests on it, from 0 to 1. */
  share: number
  info: RegistryInfo | undefined
  fragility: Fragility | null
  /** Load and fragility together. This is what the budget follows. */
  weight: number
}

/** Somewhere money can go. One funding page often covers many packages. */
export interface Payee {
  key: string
  label: string
  url: string | null
  holdings: Holding[]
  weight: number
}

export interface PlanRules {
  budget: number
  minimum: number
  cap: number
  limit: number
  onlyShipped: boolean
  onlyPayable: boolean
}

export interface Plan {
  payees: (Payee & { amount: number })[]
  split: Split
  /** Payees that were in the running but got nothing. */
  passedOver: number
  /** Heavy, fragile packages with no funding page, heaviest first. */
  unpayable: Holding[]
}

/** Until npm has been asked, every package is treated as average. */
const UNKNOWN_FRAGILITY = 0.5

export function weigh(share: number, fragility: Fragility | null): number {
  return Math.sqrt(share) * (fragility?.score ?? UNKNOWN_FRAGILITY) ** 2
}

export function holdingsOf(graph: Graph, registry: ReadonlyMap<string, RegistryInfo>, now: number): Holding[] {
  const byName = Map.groupBy(graph.nodes, (node) => node.name)
  return [...byName].map(([name, nodes]) => {
    const load = nodes.length === 1 ? nodes[0]!.load : restingOn(graph.nodes, nodes.map((node) => node.index)).length
    // The app rests on everything, so it counts as one more.
    const share = (load + 1) / (graph.nodes.length + 1)
    const info = registry.get(name)
    const fragility = fragilityOf(info, now)
    return {
      name,
      nodes: nodes.map((node) => node.index),
      versions: nodes.map((node) => node.version),
      ships: nodes.some((node) => node.ships),
      direct: nodes.some((node) => node.direct),
      load,
      share,
      info,
      fragility,
      weight: info && info.status !== 'ok' ? 0 : weigh(share, fragility),
    }
  })
}

/** Names the page money goes to, in words people recognise. */
export function pageLabel(url: string): string {
  const { hostname, pathname, searchParams } = new URL(url)
  const host = hostname.replace(/^www\./, '')
  const parts = pathname.split('/').filter(Boolean)
  if (host === 'github.com' && parts[0] === 'sponsors' && parts[1]) return `${parts[1]} on GitHub Sponsors`
  if (host === 'github.com' && searchParams.has('sponsor')) return `${parts.join('/')} on GitHub Sponsors`
  if (host === 'opencollective.com' && parts[0]) return `${parts[0]} on Open Collective`
  if (host === 'tidelift.com') return `${decodeURIComponent(parts.at(-1) ?? 'a package')} on Tidelift`
  if (host === 'patreon.com' && parts[0]) return `${parts.at(-1)} on Patreon`
  return parts.length > 0 && parts.length < 3 ? `${host}/${parts.join('/')}` : host
}

export function payeesOf(holdings: Holding[]): Payee[] {
  const groups = Map.groupBy(holdings, (item) => {
    const url = item.info?.funding
    return url ? url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : `npm:${item.name}`
  })
  return [...groups].map(([key, items]) => {
    const url = items[0]!.info?.funding ?? null
    const ranked = items.sort((a, b) => b.weight - a.weight || (a.name < b.name ? -1 : 1))
    return {
      key,
      label: url ? pageLabel(url) : ranked[0]!.name,
      url,
      holdings: ranked,
      weight: ranked.reduce((sum, item) => sum + item.weight, 0),
    }
  })
}

/** A thin root: a real part of the tree rests on it, and few people hold it up. */
export function isThin(item: Holding): boolean {
  return item.fragility !== null && item.fragility.score >= FRAGILE_FROM && item.load >= 2 && item.share >= 0.02
}

export function makePlan(holdings: Holding[], rules: PlanRules): Plan {
  const eligible = holdings.filter((item) => item.weight > 0 && (item.ships || !rules.onlyShipped))
  const payees = payeesOf(eligible).filter((payee) => payee.url !== null || !rules.onlyPayable)
  const split = splitBudget(payees, rules)
  const paid = payees
    .filter((payee) => split.amounts.has(payee.key))
    .map((payee) => ({ ...payee, amount: split.amounts.get(payee.key)! }))
    .sort((a, b) => b.amount - a.amount || b.weight - a.weight || (a.key < b.key ? -1 : 1))
  return {
    payees: paid,
    split,
    passedOver: payees.length - paid.length,
    unpayable: eligible
      .filter((item) => isThin(item) && !item.info?.funding)
      .sort((a, b) => b.weight - a.weight || (a.name < b.name ? -1 : 1)),
  }
}
