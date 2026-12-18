import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildGraph } from '../src/engine/graph.ts'
import { parseFiles } from '../src/engine/parse/index.ts'
import { growRoots, routeToPlant, STRIDE, type Area } from '../src/roots/layout.ts'
import type { Sample } from '../src/samples/index.ts'

const wide: Area = { width: 1440, left: 360, right: 1400, crown: 880, minBand: 190, minFirst: 400, room: 1 }
const phone: Area = { width: 360, left: 14, right: 346, crown: 230, minBand: 210, minFirst: 400, room: 0.48 }

const graphOf = async (name: string) => {
  const sample = JSON.parse(readFileSync(new URL(`../src/samples/${name}.json`, import.meta.url), 'utf8')) as Sample
  return buildGraph(await parseFiles([{ name: 'package-lock.json', text: sample.lockfile }]))
}

describe('root drawing', () => {
  it('grows the same roots from the same file', async () => {
    const points = async () => growRoots(await graphOf('this-site'), wide).strands.map((strand) => [...strand.points])
    expect(await points()).toEqual(await points())
  })

  it.each([
    ['this-site', wide],
    ['this-site', phone],
    ['this-site-2025', wide],
    ['this-site-2025', phone],
  ] as const)('%s keeps every package in its own stratum and on the screen', async (name, area) => {
    const graph = await graphOf(name)
    const layout = growRoots(graph, area)
    for (const node of graph.nodes) {
      const band = layout.bands.find((item) => node.depth >= item.from && node.depth <= item.to)!
      const knot = layout.knots[node.index]!
      expect(knot.y).toBeGreaterThan(band.top - 24)
      expect(knot.y).toBeLessThan(band.bottom + 24)
      expect(knot.x).toBeGreaterThan(area.left - 24)
      expect(knot.x).toBeLessThan(area.right + 24)
    }
    const numbers = layout.strands.flatMap((strand) => [...strand.points])
    expect(numbers.every(Number.isFinite)).toBe(true)
  })

  it('swells with load, so the heaviest package has the widest root', async () => {
    const graph = await graphOf('this-site')
    const { knots } = growRoots(graph, wide)
    const heaviest = graph.nodes.reduce((best, node) => (node.load > best.load ? node : best))
    const lightest = graph.nodes.filter((node) => node.load === 0)
    for (const node of lightest) expect(knots[heaviest.index]!.r).toBeGreaterThan(knots[node.index]!.r)
  })

  it('always leads from a package back to the plant', async () => {
    const graph = await graphOf('this-site')
    const layout = growRoots(graph, wide)
    for (const node of graph.nodes) {
      const owners = new Set([...routeToPlant(layout, node.index).keys()].map((index) => layout.strands[index]!.node))
      for (let at = node.index; at !== -1; at = graph.nodes[at]!.parent) expect(owners).toContain(at)
      expect(owners.size).toBe(node.depth)
    }
  })

  it('grows outwards: every strand starts no earlier than the one it leaves', async () => {
    const layout = growRoots(await graphOf('this-site-2025'), wide)
    for (const strand of layout.strands) {
      const grown = strand.points.filter((_, i) => i % STRIDE === 3)
      expect(grown[0]).toBeGreaterThanOrEqual(strand.start - 0.01)
      if (strand.from !== -1) expect(strand.start).toBeGreaterThanOrEqual(layout.strands[strand.from]!.start)
    }
  })
})
