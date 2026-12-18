import { useCallback, useEffect, useRef, useState } from 'react'
import type { RegistryInfo } from '../engine/fragility.ts'
import { buildGraph, type Graph } from '../engine/graph.ts'
import { parseFiles } from '../engine/parse/index.ts'
import { LockfileError, type SourceFile } from '../engine/types.ts'
import { browserCache } from '../registry/cache.ts'
import { lookUp } from '../registry/lookup.ts'
import { loadSample, type SampleKey } from '../samples/index.ts'

export type Registry = ReadonlyMap<string, RegistryInfo>

export type Asking =
  | { state: 'waiting' }
  | { state: 'running'; done: number; total: number }
  | { state: 'done' }
  | { state: 'skipped' }

export interface Tree {
  graph: Graph
  /** What to call it in a sentence. */
  name: string
  sample: SampleKey | null
  registry: Registry
  /** Which moment the registry facts describe. */
  asOf: number
  asking: Asking
}

export interface Problem {
  message: string
  hint: string
}

const LARGEST = 60_000_000

export const namesIn = (graph: Graph) => [...new Set(graph.nodes.map((node) => node.name))]

const named = (graph: Graph, files: SourceFile[]) => graph.appName ?? files[0]?.name ?? 'Your app'

/** Everything about the tree on screen: reading the file, asking npm, and what came back. */
export function useTree() {
  const [tree, setTree] = useState<Tree | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [reading, setReading] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const latest = useRef(0)

  const openSample = useCallback(async (key: SampleKey) => {
    const turn = ++latest.current
    abort.current?.abort()
    setProblem(null)
    setReading(true)
    try {
      const { sample, registry } = await loadSample(key)
      const graph = buildGraph(await parseFiles([{ name: sample.fileName, text: sample.lockfile }]))
      if (turn !== latest.current) return
      setTree({
        graph,
        name: key === 'site' ? 'This site' : 'This site in 2025',
        sample: key,
        registry,
        asOf: sample.fetchedAt,
        asking: { state: 'done' },
      })
    } catch {
      if (turn === latest.current) setProblem({ message: 'The sample did not load.', hint: 'Check your connection and try again, or open a lockfile of your own.' })
    } finally {
      if (turn === latest.current) setReading(false)
    }
  }, [])

  const openFiles = useCallback(async (list: Iterable<File>) => {
    const picked = [...list].slice(0, 4)
    if (picked.length === 0) return false
    const turn = ++latest.current
    setProblem(null)
    setReading(true)
    try {
      if (picked.some((file) => file.size > LARGEST)) {
        throw new LockfileError('That file is over 60 MB, which is too large to be a lockfile.', 'Drop the lockfile itself, not the project folder.')
      }
      const files = await Promise.all(picked.map(async (file) => ({ name: file.name, text: await file.text() })))
      const graph = buildGraph(await parseFiles(files))
      if (turn !== latest.current) return false
      abort.current?.abort()
      setTree({ graph, name: named(graph, files), sample: null, registry: new Map(), asOf: Date.now(), asking: { state: 'waiting' } })
      return true
    } catch (error) {
      if (turn !== latest.current) return false
      setProblem(
        error instanceof LockfileError
          ? { message: error.message, hint: error.hint }
          : { message: `${picked[0]!.name} could not be read.`, hint: 'Drop a package-lock.json, pnpm-lock.yaml, yarn.lock or package.json.' },
      )
      return false
    } finally {
      if (turn === latest.current) setReading(false)
    }
  }, [])

  /** Sends package names to npm. Only ever called from a button. */
  const askNpm = useCallback(async (graph: Graph, only?: string[]) => {
    const names = only ?? namesIn(graph)
    const control = new AbortController()
    abort.current?.abort()
    abort.current = control
    const fresh = new Map<string, RegistryInfo>()
    const seen = new Set<string>()
    let timer = 0

    // Answers arrive hundreds at a time. Show them in small batches, not one render each.
    const flush = (asking: Asking) => {
      clearTimeout(timer)
      timer = 0
      const batch = new Map(fresh)
      fresh.clear()
      setTree((current) => (current?.graph === graph ? { ...current, registry: new Map([...current.registry, ...batch]), asking, asOf: Date.now() } : current))
    }
    const running = (): Asking => ({ state: 'running', done: seen.size, total: names.length })
    flush(running())
    try {
      await lookUp(names, {
        signal: control.signal,
        cache: browserCache(),
        onInfo: (name, info) => {
          fresh.set(name, info)
          seen.add(name)
          if (timer === 0) timer = window.setTimeout(() => flush(running()), 180)
        },
      })
      flush({ state: 'done' })
    } catch {
      clearTimeout(timer)
      if (!control.signal.aborted || abort.current === control) flush({ state: 'skipped' })
    }
  }, [])

  const stopAsking = useCallback(() => abort.current?.abort(), [])
  const skip = useCallback(() => setTree((current) => current && { ...current, asking: { state: 'skipped' } }), [])

  useEffect(() => () => abort.current?.abort(), [])

  return { tree, problem, reading, openSample, openFiles, askNpm, stopAsking, skip }
}
