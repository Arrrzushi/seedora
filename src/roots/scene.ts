import type { Graph } from '../engine/graph.ts'
import { canvasRenderer } from './canvas2d.ts'
import { growRoots, routeToPlant, STRIDE, type Area, type RootLayout } from './layout.ts'
import { drawGrass, drawPlant, drawStones } from './plant.ts'
import { hash } from './random.ts'
import { STATE, type Renderer, type View } from './renderer.ts'
import { webglRenderer } from './webgl.ts'

const CELL = 32
const HIDDEN = -120

/** Moves towards a target without ever being reset, so it can change its mind halfway. */
const approach = (value: number, target: number, rate: number, dt: number, close: number) => {
  const next = target + (value - target) * Math.exp(-dt / rate)
  return Math.abs(next - target) < close ? target : next
}

/** Owns the roots on one canvas: what is grown, which are chosen, which are funded, and where they are. */
export class RootScene {
  layout: RootLayout | null = null
  view: View = { x: 0, y: 0, scale: 1 }
  calm = false

  private readonly renderer: Renderer
  private graph: Graph | null = null
  private now = new Float32Array(0)
  private goal = new Float32Array(0)
  private grid = new Map<number, number[]>()
  private fragile: (node: number) => number = () => 0
  private funded = new Set<number>()
  private grow = HIDDEN
  private growGoal = HIDDEN
  private dim = 0
  private front = 1e6
  private vital = 0
  private time = 0
  private breeze = 0
  private chosen = false
  private dirty = true
  private moving = false

  constructor(canvas: HTMLCanvasElement) {
    this.renderer =
      webglRenderer(canvas, () => {
        this.renderer.setState(this.now)
        this.dirty = true
      }) ?? canvasRenderer(canvas)
  }

  resize(width: number, height: number): void {
    // Above this many pixels the soil costs more than the eye can tell.
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(5_200_000 / Math.max(1, width * height)))
    this.renderer.resize(width, height, dpr)
    this.dirty = true
  }

  setGraph(graph: Graph, area: Area, plantSize: number): RootLayout {
    this.graph = graph
    const layout = growRoots(graph, area)
    this.layout = layout
    this.renderer.setWorld({
      layout,
      bands: layout.bands,
      stones: drawStones(layout),
      plant: [...drawPlant(layout.crown, plantSize), ...drawGrass(area.width, layout.crown)],
    })
    this.now = new Float32Array(layout.strands.length * STATE)
    this.goal = new Float32Array(layout.strands.length * STATE)
    layout.strands.forEach((strand, i) => {
      const seed = (hash(graph.nodes[strand.node]!.name) % 997) / 997
      this.now[i * STATE + 6] = seed
      this.goal[i * STATE + 6] = seed
      this.now[i * STATE + 7] = strand.back
      this.goal[i * STATE + 7] = strand.back
    })
    this.indexPoints(layout)
    this.choose([])
    this.applyFragile(true)
    this.applyFunded()
    this.now.set(this.goal)
    this.dirty = true
    return layout
  }

  /** Puts every solid point in a grid, so finding the root under the pointer takes no search. */
  private indexPoints(layout: RootLayout): void {
    this.grid = new Map()
    layout.strands.forEach((strand, i) => {
      if (strand.fine) return
      let last = NaN
      for (let p = 0; p < strand.points.length; p += STRIDE) {
        const key = Math.floor(strand.points[p]! / CELL) * 8192 + Math.floor(strand.points[p + 1]! / CELL)
        if (key === last) continue
        last = key
        const list = this.grid.get(key)
        if (list) list.push(i)
        else this.grid.set(key, [i])
      }
    })
  }

  /** The package whose root is nearest to a point on the canvas, or null. */
  pick(screenX: number, screenY: number, slack: number): number | null {
    if (!this.layout) return null
    const x = this.view.x + screenX / this.view.scale
    const y = this.view.y + screenY / this.view.scale
    const reach = slack / this.view.scale
    const cells = Math.ceil((reach + 16) / CELL)
    const cx = Math.floor(x / CELL)
    const cy = Math.floor(y / CELL)
    let best = reach
    let found: number | null = null
    const seen = new Set<number>()
    for (let i = -cells; i <= cells; i++) {
      for (let j = -cells; j <= cells; j++) {
        for (const index of this.grid.get((cx + i) * 8192 + cy + j) ?? []) {
          if (seen.has(index)) continue
          seen.add(index)
          const { points, node } = this.layout.strands[index]!
          for (let p = 0; p < points.length; p += STRIDE) {
            if (points[p + 3]! > this.grow) break
            const gap = Math.hypot(points[p]! - x, points[p + 1]! - y) - points[p + 2]!
            if (gap < best) {
              best = gap
              found = node
            }
          }
        }
      }
    }
    return found
  }

  setFragile(of: (node: number) => number): void {
    this.fragile = of
    this.applyFragile(false)
  }

  private applyFragile(now: boolean): void {
    this.layout?.strands.forEach((strand, i) => {
      this.goal[i * STATE] = this.fragile(strand.node)
      if (now) this.now[i * STATE] = this.goal[i * STATE]!
    })
    this.moving = true
  }

  /** Colours the funded packages, then lets the colour climb from the deepest one to the plant. */
  setFunded(nodes: Set<number>): void {
    if (this.funded.size === 0 && nodes.size > 0 && this.layout) this.front = this.calm ? HIDDEN : this.layout.longest
    this.funded = nodes
    this.applyFunded()
  }

  private applyFunded(): void {
    const { layout } = this
    if (!layout) return
    const carry = new Float32Array(layout.strands.length)
    for (const node of this.funded) {
      for (const [strand, until] of routeToPlant(layout, node)) {
        if (layout.strands[strand]!.node !== node) carry[strand] = Math.max(carry[strand]!, Math.min(until, 1e6))
      }
    }
    layout.strands.forEach((strand, i) => {
      this.goal[i * STATE + 1] = this.funded.has(strand.node) ? 1 : 0
      this.goal[i * STATE + 2] = carry[i]! > 0 ? 1 : 0
      if (carry[i]! > 0) this.goal[i * STATE + 4] = this.now[i * STATE + 4] = carry[i]!
    })
    this.moving = true
  }

  /** Lights the way from each package given up to the plant, and quiets everything else. */
  choose(nodes: readonly number[]): void {
    const { layout } = this
    if (!layout) return
    const route = new Map<number, number>()
    for (const node of nodes) {
      for (const [strand, until] of routeToPlant(layout, node)) route.set(strand, Math.max(until, route.get(strand) ?? 0))
    }
    const own = new Set(nodes)
    layout.strands.forEach((strand, i) => {
      const until = strand.fine && own.has(strand.node) ? 1e6 : route.get(i)
      this.goal[i * STATE + 3] = until === undefined ? 0 : 1
      if (until !== undefined) this.goal[i * STATE + 5] = this.now[i * STATE + 5] = Math.min(until, 1e6)
    })
    this.chosen = nodes.length > 0
    this.moving = true
  }

  /** Roots never shrink back while you read. They only grow further. */
  growTo(distance: number): void {
    this.growGoal = Math.max(this.growGoal, distance)
  }

  /** The first roots are already in the ground when the page opens. */
  startAt(distance: number): void {
    if (this.hidden) this.grow = distance
  }

  withdraw(): void {
    this.growGoal = HIDDEN
  }

  /** A short gust through the leaves. It dies down by itself, so an idle page draws nothing. */
  stir(strength: number): void {
    if (!this.calm) this.breeze = Math.max(this.breeze, strength)
  }

  get grown(): number {
    return this.grow
  }

  get hidden(): boolean {
    return this.grow <= 0
  }

  setView(view: View): void {
    if (view.x !== this.view.x || view.y !== this.view.y || view.scale !== this.view.scale) this.dirty = true
    this.view = view
  }

  /** Moves everything on by `dt` seconds and draws if something changed. Returns false once all is still. */
  tick(dt: number): boolean {
    if (!this.layout || !this.graph) return false
    // The first frame can carry a time from before the page was ready.
    dt = Math.max(0, dt)
    const instant = this.calm ? 0.001 : 1
    const grow = approach(this.grow, this.growGoal, (this.growGoal < this.grow ? 0.16 : 0.62) * instant, dt, 0.5)
    const dim = approach(this.dim, this.chosen ? 1 : 0, 0.09 * instant, dt, 0.004)
    const fed = this.funded.size > 0
    let { front } = this
    if (fed && front > HIDDEN) front = Math.max(HIDDEN, front - dt * Math.max(260, this.layout.longest / 2.6))
    const vital = approach(this.vital, fed && front <= 0 ? 1 : 0, 0.5 * instant, dt, 0.004)

    if (this.moving) {
      let still = true
      const { now, goal } = this
      for (let i = 0; i < now.length; i += STATE) {
        for (let k = 0; k < 4; k++) {
          const to = goal[i + k]!
          const at = now[i + k]!
          if (at === to) continue
          now[i + k] = approach(at, to, (k === 3 ? 0.07 : 0.28) * instant, dt, 0.004)
          still = false
        }
      }
      this.moving = !still
      this.renderer.setState(now)
      this.dirty = true
    }

    const changed = grow !== this.grow || dim !== this.dim || front !== this.front || vital !== this.vital
    this.grow = grow
    this.dim = dim
    this.front = front
    this.vital = vital
    this.breeze = approach(this.breeze, 0, 2.2, dt, 0.01)
    const swaying = this.breeze > 0
    if (swaying) this.time += dt
    if (changed || this.dirty || swaying) {
      this.renderer.draw({ view: this.view, time: this.time, grow, dim, front, vital, sway: this.breeze })
      this.dirty = false
    }
    return changed || swaying || this.moving
  }

  destroy(): void {
    this.renderer.destroy()
    this.layout = null
  }
}
