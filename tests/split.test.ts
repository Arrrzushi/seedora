import { describe, expect, it } from 'vitest'
import { toCsv, toMarkdown } from '../src/engine/export.ts'
import { fragilityOf, hasAnswers, type RegistryInfo } from '../src/engine/fragility.ts'
import { buildGraph } from '../src/engine/graph.ts'
import { parseFiles } from '../src/engine/parse/index.ts'
import { holdingsOf, makePlan, pageLabel, type PlanRules } from '../src/engine/plan.ts'
import { splitBudget, type Claim } from '../src/engine/split.ts'

const NOW = Date.UTC(2026, 11, 18)
const YEAR = 365.25 * 24 * 3600 * 1000
const sum = (amounts: Map<string, number>) => [...amounts.values()].reduce((total, value) => total + value, 0)
const info = (over: Partial<RegistryInfo> = {}): RegistryInfo => ({
  status: 'ok', maintainers: 1, published: NOW - 6 * YEAR, latest: '1.0.0', funding: null, deprecated: false, downloads: 1e8, ...over,
})

it('does not take asking npm for hearing back from it', () => {
  expect(hasAnswers(new Map())).toBe(false)
  expect(hasAnswers(new Map([['a', info({ status: 'failed' })]]))).toBe(false)
  expect(hasAnswers(new Map([['a', info({ status: 'failed' })], ['b', info({ status: 'missing' })]]))).toBe(true)
})

describe('budget split', () => {
  const claims: Claim[] = [
    { key: 'a', weight: 5 }, { key: 'b', weight: 3 }, { key: 'c', weight: 1 }, { key: 'd', weight: 0.2 },
  ]

  it('gives whole cents that add up exactly, whatever the numbers', () => {
    // A fixed little generator keeps the 2,000 cases the same on every run.
    let seed = 7
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let run = 0; run < 2000; run++) {
      const some = Array.from({ length: 1 + Math.floor(next() * 60) }, (_, i) => ({ key: `p${i}`, weight: next() ** 4 }))
      const rules = { budget: Math.floor(next() * 500_000), minimum: 1 + Math.floor(next() * 2000), cap: 0.05 + next(), limit: 1 + Math.floor(next() * 40) }
      const split = splitBudget(some, rules)
      expect(sum(split.amounts)).toBe(rules.budget)
      expect(split.amounts.size).toBeLessThanOrEqual(rules.limit)
      for (const amount of split.amounts.values()) {
        expect(Number.isInteger(amount)).toBe(true)
        if (!split.belowMinimum) expect(amount).toBeGreaterThanOrEqual(rules.minimum)
        expect(amount).toBeLessThanOrEqual(Math.ceil(rules.budget * split.cap) + 1)
      }
    }
  })

  it('pays the heaviest first and drops those who would get less than the minimum', () => {
    const { amounts } = splitBudget(claims, { budget: 10_000, minimum: 500, cap: 1, limit: 10 })
    expect([...amounts.keys()]).toEqual(['a', 'b', 'c'])
    expect(amounts.get('a')).toBe(5556)
  })

  it('hands what the cap takes off one payee to the others', () => {
    const { amounts, capRaised } = splitBudget(claims, { budget: 10_000, minimum: 100, cap: 0.4, limit: 10 })
    expect(amounts.get('a')).toBe(4000)
    expect(amounts.get('b')).toBe(4000)
    expect(capRaised).toBe(false)
  })

  it('raises the cap, and says so, when too few payees are left to place the money', () => {
    const split = splitBudget(claims.slice(0, 2), { budget: 1000, minimum: 100, cap: 0.25, limit: 10 })
    expect([...split.amounts.values()]).toEqual([500, 500])
    expect(split.capRaised).toBe(true)
  })

  it('handles nothing to split, nobody to pay, and a budget under the minimum', () => {
    expect(splitBudget(claims, { budget: 0, minimum: 500, cap: 1, limit: 5 }).amounts.size).toBe(0)
    expect(splitBudget([], { budget: 1000, minimum: 500, cap: 1, limit: 5 }).amounts.size).toBe(0)
    const small = splitBudget(claims, { budget: 300, minimum: 500, cap: 0.25, limit: 5 })
    expect([...small.amounts]).toEqual([['a', 300]])
    expect(small.belowMinimum).toBe(true)
  })
})

describe('fragility', () => {
  it('is highest for one person, long quiet and few users', () => {
    expect(fragilityOf(info({ downloads: 500 }), NOW)!.score).toBe(1)
    expect(fragilityOf(info({ maintainers: 8, published: NOW }), NOW)!.score).toBe(0)
  })

  it('leaves out a sign npm did not answer for instead of guessing it', () => {
    const score = fragilityOf(info({ maintainers: 2, published: null, downloads: null }), NOW)!.score
    expect(score).toBeCloseTo(0.6)
  })

  it('is high for anything deprecated, and unknown for packages npm does not have', () => {
    expect(fragilityOf(info({ maintainers: 20, published: NOW, deprecated: true }), NOW)!.score).toBe(0.9)
    expect(fragilityOf(info({ status: 'missing' }), NOW)).toBeNull()
    expect(fragilityOf(undefined, NOW)).toBeNull()
  })
})

describe('plan', () => {
  const rules: PlanRules = { budget: 10_000, minimum: 500, cap: 1, limit: 10, onlyShipped: false, onlyPayable: true }
  const plan = async (over: Partial<PlanRules> = {}) => {
    const lockfile = {
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { top: '1' }, devDependencies: { tool: '1' } },
        'node_modules/top': { version: '1.0.0', dependencies: { left: '1', right: '1', '@acme/secret': '1' } },
        'node_modules/left': { version: '1.0.0', dependencies: { deep: '1' } },
        'node_modules/right': { version: '1.0.0', dependencies: { deep: '1' } },
        'node_modules/deep': { version: '1.0.0' },
        'node_modules/@acme/secret': { version: '1.0.0' },
        'node_modules/tool': { version: '1.0.0' },
      },
    }
    const graph = buildGraph(await parseFiles([{ name: 'package-lock.json', text: JSON.stringify(lockfile) }]))
    const page = 'https://github.com/sponsors/ada'
    const registry = new Map([
      ['top', info({ maintainers: 4, published: NOW })],
      ['left', info({ funding: page })],
      ['right', info({ funding: 'https://GitHub.com/sponsors/ada/' })],
      ['deep', info()],
      ['tool', info({ funding: 'https://opencollective.com/tool' })],
      ['@acme/secret', info({ status: 'missing' })],
    ])
    return makePlan(holdingsOf(graph, registry, NOW), { ...rules, ...over })
  }

  it('puts packages that share a funding page into one payment', async () => {
    const { payees } = await plan()
    expect(payees.map((payee) => [payee.label, payee.holdings.length])).toEqual([
      ['ada on GitHub Sponsors', 2],
      ['tool on Open Collective', 1],
    ])
  })

  it('lists thin packages that have nowhere to send money', async () => {
    expect((await plan()).unpayable.map((item) => item.name)).toEqual(['deep'])
  })

  it('can leave dev tools out, and never pays a package npm does not know', async () => {
    const { payees } = await plan({ onlyShipped: true, onlyPayable: false })
    const names = payees.flatMap((payee) => payee.holdings.map((item) => item.name))
    expect(names).not.toContain('tool')
    expect(names).not.toContain('@acme/secret')
    expect(names).toContain('deep')
  })

  it('exports rows that add up and cannot run as formulas', async () => {
    const result = await plan({ onlyPayable: false })
    result.payees[0]!.label = '=HYPERLINK("x")'
    const meta = { project: 'my_app', packages: 6, currency: 'USD', budget: 10_000, now: NOW }
    const rows = toCsv(result, meta).trim().split('\r\n')
    expect(rows[1]).toMatch(/^"'=HYPERLINK\(""x""\)",/)
    const total = rows.slice(1).reduce((all, row) => all + Number(/,(\d+\.\d\d),USD,/.exec(row)![1]), 0)
    expect(total).toBeCloseTo(100)
    const markdown = toMarkdown(result, meta)
    expect(markdown).toContain('# Monthly funding for my\\_app')
    expect(markdown).toContain('Nothing has been paid yet')
  })

  it('names funding pages the way people know them', () => {
    expect(pageLabel('https://github.com/vitejs/vite?sponsor=1')).toBe('vitejs/vite on GitHub Sponsors')
    expect(pageLabel('https://opencollective.com/babel')).toBe('babel on Open Collective')
    expect(pageLabel('https://paulmillr.com/funding/')).toBe('paulmillr.com/funding')
  })
})
