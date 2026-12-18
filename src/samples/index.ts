import type { RegistryInfo } from '../engine/fragility.ts'

/** A real lockfile with the registry answers saved next to it, so it works without any network. */
export interface Sample {
  fileName: string
  lockfile: string
  fetchedAt: number
  registry: Record<string, [maintainers: number, published: number | null, latest: string, funding: string | null, downloads: number | null, deprecated: 0 | 1]>
}

export type SampleKey = 'site' | 'site2025'

const loaders: Record<SampleKey, () => Promise<{ default: unknown }>> = {
  site: () => import('./this-site.json'),
  site2025: () => import('./this-site-2025.json'),
}

export async function loadSample(key: SampleKey): Promise<{ sample: Sample; registry: Map<string, RegistryInfo> }> {
  const sample = (await loaders[key]()).default as Sample
  const registry = new Map(
    Object.entries(sample.registry).map(([name, [maintainers, published, latest, funding, downloads, deprecated]]) => [
      name,
      { status: 'ok' as const, maintainers, published, latest, funding, downloads, deprecated: deprecated === 1 },
    ]),
  )
  return { sample, registry }
}
