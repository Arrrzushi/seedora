import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildGraph } from '../src/engine/graph.ts'
import { parseFiles } from '../src/engine/parse/index.ts'
import { LockfileError } from '../src/engine/types.ts'

const read = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')
const file = (name: string) => ({ name, text: read(name) })
const inline = (value: unknown) => ({ name: 'package-lock.json', text: JSON.stringify(value) })

/** The same project, installed by seven different package managers. */
const everyFormat = ['npm-v1.json', 'npm-v2.json', 'npm-v3.json', 'pnpm-v5.yaml', 'pnpm-v6.yaml', 'pnpm-v9.yaml', 'yarn-v1.lock', 'yarn-berry.lock']

describe('every lockfile format', () => {
  const picture = async (name: string) => {
    const graph = buildGraph(await parseFiles([file(name), file('package.json')]))
    return graph.nodes.map((node) => `${node.depth} ${node.id} <- ${node.load}`)
  }

  it.each(everyFormat)('%s gives the same tree as npm v3', async (name) => {
    expect(await picture(name)).toEqual(await picture('npm-v3.json'))
  })

  it('reads the direct packages from package.json when the lockfile leaves them out', async () => {
    const alone = await parseFiles([file('yarn-v1.lock')])
    expect(alone.inferredDirect).toBe(true)
    expect([...alone.direct.keys()].some((id) => id.startsWith('chalk@'))).toBe(false)
    const together = await parseFiles([file('package.json'), file('yarn-v1.lock')])
    expect(together.inferredDirect).toBe(false)
    expect(together.direct.size).toBe(4)
  })
})

describe('npm details', () => {
  it('finds the nearest copy of a package first, then looks in the folders above', async () => {
    const lock = await parseFiles([
      inline({
        name: 'app',
        lockfileVersion: 3,
        packages: {
          '': { dependencies: { a: '1', b: '2' } },
          'node_modules/a': { version: '1.0.0', dependencies: { b: '1', c: '1' } },
          'node_modules/a/node_modules/b': { version: '1.0.0', dependencies: { c: '1' } },
          'node_modules/b': { version: '2.0.0' },
          'node_modules/c': { version: '1.0.0' },
        },
      }),
    ])
    expect([...lock.packages.get('a@1.0.0')!.deps].sort()).toEqual(['b@1.0.0', 'c@1.0.0'])
    expect([...lock.packages.get('b@1.0.0')!.deps]).toEqual(['c@1.0.0'])
    expect([...lock.direct.keys()].sort()).toEqual(['a@1.0.0', 'b@2.0.0'])
  })

  it('treats workspaces as part of the app, and keeps dev and shipped packages apart', async () => {
    const lock = await parseFiles([
      inline({
        lockfileVersion: 3,
        packages: {
          '': { name: 'mono', workspaces: ['packages/*'] },
          'node_modules/@mono/ui': { resolved: 'packages/ui', link: true },
          'packages/ui': { name: '@mono/ui', dependencies: { react: '19' }, devDependencies: { vite: '8' } },
          'packages/web': { name: '@mono/web', dependencies: { '@mono/ui': '*', vite: '8' } },
          'node_modules/react': { version: '19.0.0' },
          'packages/web/node_modules/vite': { version: '8.0.0' },
          'node_modules/vite': { version: '7.0.0' },
        },
      }),
    ])
    expect(Object.fromEntries(lock.direct)).toEqual({ 'react@19.0.0': false, 'vite@7.0.0': true, 'vite@8.0.0': false })
    expect(lock.packages.has('@mono/ui@unknown')).toBe(false)
  })

  it('follows an alias to the package it really is', async () => {
    const lock = await parseFiles([
      inline({
        lockfileVersion: 3,
        packages: { '': { dependencies: { old: 'npm:lodash@3' } }, 'node_modules/old': { name: 'lodash', version: '3.0.0' } },
      }),
    ])
    expect([...lock.direct.keys()]).toEqual(['lodash@3.0.0'])
  })
})

describe('other shapes', () => {
  it('marks a bare package.json as the top layer only', async () => {
    const lock = await parseFiles([file('package.json')])
    expect(lock.topLevelOnly).toBe(true)
    expect([...lock.packages.keys()]).toContain('ora@^5.4.1')
  })

  it('reads peer suffixes and aliases in pnpm', async () => {
    const text = [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      "      dom: {specifier: ^19, version: 19.0.0(react@19.0.0)}",
      "      old: {specifier: 'npm:lodash@3', version: lodash@3.0.0}",
      "      local: {specifier: 'workspace:*', version: link:../local}",
      'packages:',
      '  dom@19.0.0: {}',
      '  react@19.0.0: {}',
      '  lodash@3.0.0: {}',
      "  '@x/linux@1.0.0': {os: [linux]}",
      'snapshots:',
      "  dom@19.0.0(react@19.0.0): {dependencies: {react: 19.0.0}, optionalDependencies: {'@x/linux': 1.0.0}}",
      '  react@19.0.0: {}',
      '  lodash@3.0.0: {}',
      "  '@x/linux@1.0.0': {optional: true}",
    ].join('\n')
    const graph = buildGraph(await parseFiles([{ name: 'pnpm-lock.yaml', text }]))
    expect(graph.nodes.map((node) => node.id)).toEqual(['dom@19.0.0', 'lodash@3.0.0', 'react@19.0.0'])
    expect(graph.platformBuilds).toBe(1)
  })
})

describe('files that cannot be read', () => {
  const failure = async (name: string, text: string) => {
    const error = await parseFiles([{ name, text }]).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(LockfileError)
    expect((error as LockfileError).hint.length).toBeGreaterThan(10)
    return (error as LockfileError).message
  }

  it('says what is wrong and what to do', async () => {
    expect(await failure('notes.txt', 'hello')).toContain('not a file Seedora can read')
    expect(await failure('package-lock.json', '{"lockfileVersion": 3, <<<<<<< HEAD')).toContain('not valid JSON')
    expect(await failure('pnpm-lock.yaml', "lockfileVersion: '9.0'\npackages: {{{")).toContain('not valid YAML')
    expect(await failure('package.json', '{"name":"empty"}')).toContain('lists no packages')
    expect(await failure('package-lock.json', '{"lockfileVersion":3,"packages":{"":{}}}')).toContain('lists no packages')
  })
})
