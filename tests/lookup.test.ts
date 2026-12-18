import { describe, expect, it } from 'vitest'
import type { RegistryInfo } from '../src/engine/fragility.ts'
import { lookUp, readFunding } from '../src/registry/lookup.ts'

const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers })

function fakeNpm(answer: (url: string, times: number) => Response | Error) {
  const calls = new Map<string, number>()
  const fetcher = (async (input: string) => {
    const times = (calls.get(input) ?? 0) + 1
    calls.set(input, times)
    const result = answer(input, times)
    if (result instanceof Error) throw result
    return result
  }) as unknown as typeof fetch
  return { calls, fetcher }
}

async function run(names: string[], fetcher: typeof fetch, extra: Partial<Parameters<typeof lookUp>[1]> = {}) {
  const found = new Map<string, RegistryInfo>()
  const pauses: number[] = []
  await lookUp(names, { fetcher, pause: async (ms) => void pauses.push(ms), onInfo: (name, info) => found.set(name, info), ...extra })
  return { found, pauses }
}

const manifest = { version: '2.0.0', maintainers: [{}, {}], _npmOperationalInternal: { tmp: 'tmp/a_2.0.0_1607435675054_0.7' } }

describe('npm lookup', () => {
  it('reads people, dates and funding, and asks for plain names in bulk', async () => {
    const npm = fakeNpm((url) => {
      if (url.includes('last-week/a,b')) return reply(200, { a: { downloads: 10 }, b: { downloads: 20 } })
      if (url.includes('last-week/@s/c')) return reply(200, { downloads: 30 })
      return reply(200, { ...manifest, funding: { url: 'https://opencollective.com/a' } })
    })
    const { found } = await run(['a', 'b', '@s/c'], npm.fetcher)
    expect(found.get('a')).toEqual({
      status: 'ok', maintainers: 2, published: 1607435675054, latest: '2.0.0',
      funding: 'https://opencollective.com/a', deprecated: false, downloads: 10,
    })
    expect(found.get('@s/c')!.downloads).toBe(30)
    expect([...npm.calls.keys()]).toContain('https://registry.npmjs.org/@s%2fc/latest')
  })

  it('falls back to the full history when the short answer has no date', async () => {
    const npm = fakeNpm((url) => (url.endsWith('/latest') ? reply(200, { version: '1.0.0', maintainers: [{}] }) : reply(200, { time: { '1.0.0': '2014-05-01T00:00:00.000Z' } })))
    expect((await run(['old'], npm.fetcher)).found.get('old')!.published).toBe(Date.UTC(2014, 4, 1))
  })

  it('skips private packages and carries on when one keeps failing', async () => {
    const npm = fakeNpm((url) => {
      if (url.includes('private')) return reply(404, 'Not Found')
      if (url.includes('flaky')) return new Error('offline')
      return reply(200, manifest)
    })
    const { found } = await run(['@me/private', 'flaky', 'fine'], npm.fetcher)
    expect([...found].map(([name, info]) => [name, info.status])).toEqual(
      expect.arrayContaining([['@me/private', 'missing'], ['flaky', 'failed'], ['fine', 'ok']]),
    )
    expect(npm.calls.get('https://registry.npmjs.org/flaky/latest')).toBe(3)
  })

  it('waits as long as npm asks when it is busy', async () => {
    const npm = fakeNpm((_, times) => (times === 1 ? reply(429, {}, { 'retry-after': '3' }) : reply(200, manifest)))
    expect((await run(['a'], npm.fetcher)).pauses[0]).toBe(3000)
  })

  it('does not ask npm again for what is saved', async () => {
    const npm = fakeNpm(() => reply(200, manifest))
    const saved: RegistryInfo = { status: 'ok', maintainers: 9, published: 1, latest: '1', funding: null, deprecated: false, downloads: 1 }
    const { found } = await run(['a'], npm.fetcher, { cache: { read: async () => new Map([['a', saved]]), write: () => undefined } })
    expect(found.get('a')).toBe(saved)
    expect(npm.calls.size).toBe(0)
  })

  it('only accepts web links as funding pages', () => {
    expect(readFunding('javascript:alert(1)')).toBeNull()
    expect(readFunding([{ url: 'nope' }, { url: 'https://a.dev/give' }])).toBe('https://a.dev/give')
    expect(readFunding(undefined)).toBeNull()
  })
})
