import type { LockKind, ParsedLock } from './types.ts'

export interface GraphNode {
  index: number
  id: string
  name: string
  version: string
  /** Steps from the app. Packages the app asks for are 1. */
  depth: number
  /** The package that sits between this one and the app on the shortest route, or -1 for the app itself. */
  parent: number
  deps: number[]
  dependents: number[]
  direct: boolean
  /** True when the shipped app needs it. Dev tools are false. */
  ships: boolean
  /** How many other packages stop working without this one. */
  load: number
}

export interface Graph {
  kind: LockKind
  format: string
  appName: string | null
  nodes: GraphNode[]
  maxDepth: number
  knowsDev: boolean
  inferredDirect: boolean
  topLevelOnly: boolean
  /** Builds for one operating system or processor. Left out, because a machine installs at most one or two. */
  platformBuilds: number
}

export function buildGraph(lock: ParsedLock): Graph {
  const kept = new Map([...lock.packages].filter(([, pkg]) => !pkg.platform))
  const depsOf = (id: string) => [...kept.get(id)!.deps].filter((dep) => kept.has(dep) && dep !== id).sort()

  // Breadth first from the app, in name order, so one file always gives one graph.
  const depth = new Map<string, number>()
  const walk = (start: string[]) => {
    let layer = start
    for (let steps = 1; layer.length > 0; steps++) {
      const next = new Set<string>()
      for (const id of layer) depth.set(id, Math.min(steps, depth.get(id) ?? Infinity))
      for (const id of layer) for (const dep of depsOf(id)) if (!depth.has(dep)) next.add(dep)
      layer = [...next].sort()
    }
  }
  const direct = new Map([...lock.direct].filter(([id]) => kept.has(id)))
  walk([...direct.keys()].sort())

  // Without a list of direct packages, a ring that only points at itself is never reached. Enter it once.
  if (lock.inferredDirect) {
    for (const id of [...kept.keys()].sort()) {
      if (depth.has(id)) continue
      direct.set(id, false)
      walk([id])
    }
  }

  const ids = [...depth.keys()].sort((a, b) => depth.get(a)! - depth.get(b)! || (a < b ? -1 : 1))
  const indexOf = new Map(ids.map((id, index) => [id, index]))
  const nodes: GraphNode[] = ids.map((id, index) => {
    const pkg = kept.get(id)!
    return {
      index,
      id,
      name: pkg.name,
      version: pkg.version,
      depth: depth.get(id)!,
      parent: -1,
      deps: depsOf(id).map((dep) => indexOf.get(dep)!),
      dependents: [],
      direct: direct.has(id),
      ships: false,
      load: 0,
    }
  })
  for (const node of nodes) for (const dep of node.deps) nodes[dep]!.dependents.push(node.index)

  // Several routes can be equally short. Share the children out, so no one root carries a whole layer.
  const children = new Array<number>(nodes.length).fill(0)
  for (const node of nodes) {
    if (node.depth === 1) continue
    const routes = node.dependents.filter((index) => nodes[index]!.depth === node.depth - 1)
    node.parent = routes.reduce((best, index) => (children[index]! < children[best]! ? index : best))
    children[node.parent]!++
  }

  markShipped(nodes, direct)
  for (const node of nodes) node.load = restingOn(nodes, [node.index]).length

  return {
    kind: lock.kind,
    format: lock.format,
    appName: lock.appName,
    nodes,
    maxDepth: nodes.at(-1)?.depth ?? 0,
    knowsDev: lock.knowsDev,
    inferredDirect: lock.inferredDirect,
    topLevelOnly: lock.topLevelOnly,
    platformBuilds: lock.packages.size - kept.size,
  }
}

function markShipped(nodes: GraphNode[], direct: Map<string, boolean>): void {
  const queue = nodes.filter((node) => direct.get(node.id) === false)
  for (const node of queue) node.ships = true
  for (let node = queue.pop(); node; node = queue.pop()) {
    for (const dep of node.deps) {
      const next = nodes[dep]!
      if (!next.ships) {
        next.ships = true
        queue.push(next)
      }
    }
  }
}

/** Every package that needs one of these, directly or through others. The ones asked about are not counted. */
export function restingOn(nodes: GraphNode[], targets: number[]): number[] {
  const seen = new Set(targets)
  const queue = [...targets]
  for (let index = queue.pop(); index !== undefined; index = queue.pop()) {
    for (const dependent of nodes[index]!.dependents) {
      if (!seen.has(dependent)) {
        seen.add(dependent)
        queue.push(dependent)
      }
    }
  }
  for (const target of targets) seen.delete(target)
  return [...seen]
}

/** From the package up to the one the app asked for. */
export function pathToApp(nodes: GraphNode[], index: number): number[] {
  const path: number[] = []
  for (let at = index; at !== -1; at = nodes[at]!.parent) path.push(at)
  return path
}
