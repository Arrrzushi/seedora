/**
 * Saves this site's own lockfile, and the one from its 2025 version, together with
 * what the npm registry says about every package in them today.
 *
 *   npm run samples              refresh both
 *   node scripts/make-samples.ts path/to/2025-lock.json   also rebuild the old lockfile
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { RegistryInfo } from '../src/engine/fragility.ts'
import { buildGraph } from '../src/engine/graph.ts'
import { parseFiles } from '../src/engine/parse/index.ts'
import { lookUp, lookUpDownloads } from '../src/registry/lookup.ts'
import type { Sample } from '../src/samples/index.ts'
import { slimLock } from './slim-lock.ts'

const at = (path: string) => new URL(`../${path}`, import.meta.url)
const infos = new Map<string, RegistryInfo>()

async function save(lockfile: string, target: string): Promise<void> {
  const graph = buildGraph(await parseFiles([{ name: 'package-lock.json', text: lockfile }]))
  const names = [...new Set(graph.nodes.map((node) => node.name))].sort()
  await lookUp(names.filter((name) => !infos.has(name)), { onInfo: (name, info) => infos.set(name, info) })
  const found = names.filter((name) => infos.get(name)?.status === 'ok')
  // npm slows down long lists of lookups. Keep asking until no download count is missing.
  for (let round = 1; round <= 8; round++) {
    const gaps = found.filter((name) => infos.get(name)!.downloads === null)
    if (gaps.length === 0) break
    if (round === 8) throw new Error(`npm gave no download count for ${gaps.length} packages. Try again later.`)
    console.log(`  ${gaps.length} download counts still missing, waiting before round ${round}`)
    await new Promise((done) => setTimeout(done, round * 5000))
    await lookUpDownloads(gaps, { onCount: (name, downloads) => infos.set(name, { ...infos.get(name)!, downloads }) })
  }
  const sample: Sample = {
    fileName: 'package-lock.json',
    lockfile,
    fetchedAt: Date.now(),
    registry: Object.fromEntries(
      found.map((name) => {
        const info = infos.get(name)!
        return [name, [info.maintainers, info.published, info.latest, info.funding, info.downloads, info.deprecated ? 1 : 0]]
      }),
    ),
  }
  writeFileSync(at(target), `${JSON.stringify(sample)}\n`)
  console.log(`${target}: ${graph.nodes.length} drawn, ${found.length} of ${names.length} names found on npm`)
}

await save(slimLock(readFileSync(at('package-lock.json'), 'utf8')), 'src/samples/this-site.json')

const old = 'src/samples/this-site-2025.json'
const given = process.argv[2]
if (given) await save(slimLock(readFileSync(given, 'utf8')), old)
else if (existsSync(at(old))) await save((JSON.parse(readFileSync(at(old), 'utf8')) as Sample).lockfile, old)
