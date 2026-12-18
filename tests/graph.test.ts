import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildGraph, pathToApp, restingOn } from '../src/engine/graph.ts'
import { parseFiles } from '../src/engine/parse/index.ts'
import type { Sample } from '../src/samples/index.ts'

type Tree = Record<string, string[]>

/** Builds an npm lockfile from a short sketch: { app: ['a'], a: ['b'] }. */
async function graphOf(tree: Tree) {
  const wants = (names: string[]) => Object.fromEntries(names.map((name) => [name, '1']))
  const packages: Record<string, unknown> = { '': { dependencies: wants(tree.app!) } }
  for (const [name, deps] of Object.entries(tree)) {
    if (name !== 'app') packages[`node_modules/${name}`] = { version: '1.0.0', dependencies: wants(deps) }
  }
  return buildGraph(await parseFiles([{ name: 'package-lock.json', text: JSON.stringify({ lockfileVersion: 3, packages }) }]))
}
const named = (graph: Awaited<ReturnType<typeof graphOf>>, name: string) => graph.nodes.find((node) => node.name === name)!

describe('graph', () => {
  it('measures depth by the shortest route', async () => {
    const graph = await graphOf({ app: ['a', 'd'], a: ['b'], b: ['c'], c: [], d: ['c'] })
    expect(named(graph, 'c').depth).toBe(2)
    expect(pathToApp(graph.nodes, named(graph, 'c').index).map((index) => graph.nodes[index]!.name)).toEqual(['c', 'd'])
  })

  it('counts everything that rests on a package, through others too', async () => {
    const graph = await graphOf({ app: ['a', 'd'], a: ['b'], b: ['c'], c: [], d: ['c'] })
    expect(named(graph, 'c').load).toBe(3)
    expect(named(graph, 'a').load).toBe(0)
  })

  it('survives packages that depend on each other', async () => {
    const graph = await graphOf({ app: ['a'], a: ['b'], b: ['c'], c: ['a'] })
    expect(graph.nodes.map((node) => node.load)).toEqual([2, 2, 2])
    expect(graph.nodes.map((node) => node.depth)).toEqual([1, 2, 3])
  })

  it('leaves out packages nothing reaches', async () => {
    const graph = await graphOf({ app: ['a'], a: [], ghost: [] })
    expect(graph.nodes.map((node) => node.name)).toEqual(['a'])
  })

  it('does not count shared dependents twice across versions', async () => {
    const graph = await graphOf({ app: ['a'], a: ['b', 'c'], b: [], c: [] })
    expect(restingOn(graph.nodes, [named(graph, 'b').index, named(graph, 'c').index])).toEqual([named(graph, 'a').index])
  })
})

describe('saved samples', () => {
  const load = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as unknown

  it('match the lockfile this site is really built from', async () => {
    const sample = load('../src/samples/this-site.json') as Sample
    const real = { name: 'package-lock.json', text: JSON.stringify(load('../package-lock.json')) }
    const ids = async (files: { name: string; text: string }[]) => buildGraph(await parseFiles(files)).nodes.map((node) => node.id)
    expect(await ids([{ name: 'package-lock.json', text: sample.lockfile }])).toEqual(await ids([real]))
  })

  it.each(['this-site', 'this-site-2025'])('%s has registry facts for every package it draws', async (name) => {
    const sample = load(`../src/samples/${name}.json`) as Sample
    const graph = buildGraph(await parseFiles([{ name: 'package-lock.json', text: sample.lockfile }]))
    expect(graph.nodes.filter((node) => !(node.name in sample.registry))).toEqual([])
  })
})
