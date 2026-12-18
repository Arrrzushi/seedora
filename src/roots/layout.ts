import type { Graph } from '../engine/graph.ts'
import { hash, random, wave } from './random.ts'

/** Values stored for every point along a strand. */
export const STRIDE = 5
/** x, y, half width, distance grown from the plant, length along the strand. */
export type Points = Float32Array

export interface Strand {
  /** The package this wood belongs to. */
  node: number
  /** The strand it grows out of, or -1 at the plant. */
  from: number
  /** Distance from the plant where it starts. */
  start: number
  layer: number
  points: Points
  /** How many of the points are the strand itself. Any after that only round off its end. */
  body: number
  /** Fine rootlets are drawn but cannot be pointed at. */
  fine: boolean
  /** How far back it sits, from 0 in front to 1. In a crowded tree the thin ones make room for the heavy ones. */
  back: number
}

export interface Band {
  /** First and last step from the app that this stratum holds. They only differ in the deepest one. */
  from: number
  to: number
  top: number
  bottom: number
  count: number
}

export interface Knot {
  /** Where the package swells, which is where its name goes. */
  x: number
  y: number
  r: number
  /** The strand that carries the swelling. */
  strand: number
  grown: number
}

export interface RootLayout {
  width: number
  left: number
  right: number
  crown: number
  /** Where the deepest stratum ends and bedrock begins. */
  depth: number
  bands: Band[]
  strands: Strand[]
  knots: Knot[]
  longest: number
}

export interface Area {
  width: number
  left: number
  right: number
  crown: number
  /** Shortest stratum that still has room for its note. */
  minBand: number
  /** The first stratum also holds the key to the drawing. */
  minFirst: number
  /** 1 on a wide screen, less on a phone, where roots are packed closer. */
  room: number
}

const MAX_BANDS = 8
const CROWN_ROOM = 64

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, value: number) => {
  const t = clamp((value - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** A well spread sequence between 0 and 1. */
function spread(index: number): number {
  let value = 0
  for (let i = index + 1, part = 0.5; i > 0; i >>= 1, part /= 2) value += part * (i & 1)
  return value
}

interface Spot {
  x: number
  y: number
  r: number
}

/** Gives every package a place inside the stratum that matches its steps from the app. */
function placeKnots(graph: Graph, area: Area, bands: Band[], swell: number[]): Spot[] {
  const { nodes } = graph
  const spots = nodes.map(() => ({ x: area.crown, y: 0, r: 0 }))
  const childCount = new Array<number>(nodes.length).fill(0)
  for (const node of nodes) if (node.parent !== -1) childCount[node.parent]!++

  const span = area.right - area.left
  const middle = (area.left + area.right) / 2
  for (let depth = 1; depth <= graph.maxDepth; depth++) {
    const band = bands[Math.min(depth, bands.length) - 1]!
    let members = nodes.filter((node) => node.depth === depth)
    if (depth === 1) {
      // The busiest roots go straight down, the small ones spread out near the surface.
      const ranked = members.sort((a, b) => childCount[b.index]! - childCount[a.index]! || a.index - b.index)
      members = []
      ranked.forEach((node, i) => (i % 2 === 0 ? members.push(node) : members.unshift(node)))
    } else {
      // Children stay near their parent, loosely. Without the slack a big tree hangs like a curtain.
      const slack = 40 + 300 * smooth(40, 400, members.length)
      const pull = new Map(members.map((node) => [node, spots[node.parent]!.x + (random(hash(node.id) ^ 77)() - 0.5) * slack]))
      members.sort((a, b) => pull.get(a)! - pull.get(b)! || a.index - b.index)
    }

    // The deepest stratum can hold several steps. Each step gets its own slice of it.
    const slices = band.to - band.from + 1
    const slice = (band.bottom - band.top) / slices
    const first = depth === 1 ? CROWN_ROOM : band.top + slice * (depth - band.from)
    const height = depth === 1 ? band.bottom - first : slice

    // Within each small neighbourhood, roots that carry others sit lowest. That keeps the strands
    // between strata short, so a big tree does not turn into a curtain.
    const rows = members.map((_, i) => spread(i))
    for (let i = 0; i < members.length; i += 7) {
      const near = members.slice(i, i + 7)
      const heights = rows.slice(i, i + 7).sort((a, b) => b - a)
      near
        .map((node, k) => ({ k: i + k, kids: childCount[node.index]! }))
        .sort((a, b) => b.kids - a.kids || a.k - b.k)
        .forEach(({ k }, order) => (rows[k] = heights[order]!))
    }

    const fill = smooth(2, 26, members.length)
    members.forEach((node, i) => {
      const rank = (i + 0.5) / members.length
      const seed = random(hash(node.id))
      // A root system is widest a little way down, then narrows. The edge is never a straight line.
      const deep = (first + height / 2) / Math.max(1, bands.at(-1)!.bottom)
      const reach = (0.82 + 0.18 * Math.sin(Math.PI * clamp(deep * 1.25 + 0.15, 0, 1))) * (0.9 + 0.1 * seed())
      const wide = middle + (rank - 0.5) * span * reach
      const home = depth === 1 ? area.crown + (rank - 0.5) * span * 0.6 : spots[node.parent]!.x + (seed() - 0.5) * 160
      const inset = clamp(height * 0.16, 14, 46)
      // Roots near the edge of the plant stay higher than the ones under it.
      const lift = depth === 1 ? 1 - 0.5 * Math.abs(rank - 0.5) * 2 : 1
      spots[node.index] = {
        x: clamp(mix(home, wide, fill), area.left, area.right) + (seed() - 0.5) * 14,
        y: first + inset + rows[i]! * (height - inset * 1.6) * lift,
        r: swell[node.index]!,
      }
    })
    settle(members.map((node) => spots[node.index]!), area, first, first + height)
  }
  return spots
}

/** Pushes neighbours apart until no two swellings crowd each other. */
function settle(spots: Spot[], area: Area, top: number, bottom: number): void {
  const cell = 56
  const size = ((area.right - area.left) * (bottom - top)) / Math.max(1, spots.length)
  const apart = Math.min(cell, Math.sqrt(size) * 0.8)
  for (let round = 0; round < 14; round++) {
    const grid = new Map<number, Spot[]>()
    const key = (x: number, y: number) => Math.floor(x / cell) * 4096 + Math.floor(y / cell)
    for (const spot of spots) {
      const at = key(spot.x, spot.y)
      const list = grid.get(at)
      if (list) list.push(spot)
      else grid.set(at, [spot])
    }
    for (const spot of spots) {
      let dx = 0
      let dy = 0
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          for (const other of grid.get(key(spot.x + i * cell, spot.y + j * cell)) ?? []) {
            if (other === spot) continue
            const ox = spot.x - other.x
            const oy = spot.y - other.y
            const gap = Math.hypot(ox, oy) || 0.1
            const want = Math.min(cell, apart + spot.r + other.r)
            if (gap < want) {
              dx += (ox / gap) * (want - gap) * 0.4
              dy += (oy / gap) * (want - gap) * 0.4
            }
          }
        }
      }
      spot.x = clamp(spot.x + clamp(dx, -18, 18), area.left + spot.r, area.right - spot.r)
      spot.y = clamp(spot.y + clamp(dy, -18, 18), top + 10 + spot.r, Math.max(top + 10 + spot.r, bottom - 12 - spot.r))
    }
  }
}

function makeBands(graph: Graph, area: Area): Band[] {
  const counts: number[] = []
  for (const node of graph.nodes) {
    const index = Math.min(node.depth, MAX_BANDS) - 1
    counts[index] = (counts[index] ?? 0) + 1
  }
  const total = graph.nodes.length
  const each = 27000 * (30 / Math.max(12, total)) ** 0.66 * area.room
  let top = CROWN_ROOM
  return counts.map((count, index) => {
    const height = Math.max(index === 0 ? area.minFirst - CROWN_ROOM : area.minBand, (count * each) / (area.right - area.left))
    const band = {
      from: index + 1,
      to: index + 1 === MAX_BANDS ? graph.maxDepth : index + 1,
      top: index === 0 ? 0 : top,
      bottom: top + height,
      count,
    }
    top += height
    return band
  })
}

interface Vec {
  x: number
  y: number
}

const unit = (x: number, y: number): Vec => {
  const size = Math.hypot(x, y) || 1
  return { x: x / size, y: y / size }
}

/** Keeps a half width and the widths it has to feed in proportion, the way real branches do. */
const JOIN = 2.35
const join = (widths: number[]) => widths.reduce((sum, r) => sum + r ** JOIN, 0) ** (1 / JOIN)

interface Arm {
  end: Vec
  kids: number[]
  arms: Arm[]
}

export function growRoots(graph: Graph, area: Area): RootLayout {
  const { nodes } = graph
  const total = nodes.length
  const bands = makeBands(graph, area)
  const thin = clamp(1.5 * (60 / Math.max(30, total)) ** 0.32, 0.5, 1.7) * (0.75 + 0.25 * area.room)
  const widest = clamp(21 - 2.1 * Math.log2(Math.max(16, total) / 16), 10, 21) * (0.6 + 0.4 * area.room)
  const heaviest = Math.max(1, ...nodes.map((node) => node.load))
  const swell = nodes.map((node) => widest * (node.load / heaviest) ** 1.25 * smooth(0, 0.09, node.load / total + 0.02))
  const spots = placeKnots(graph, area, bands, swell)

  const children: number[][] = nodes.map(() => [])
  const top: number[] = []
  for (const node of nodes) (node.parent === -1 ? top : children[node.parent]!).push(node.index)

  // A package with many children forks first, so they hang from branches and not from one point.
  const fork = (from: Vec, kids: number[]): Arm => {
    if (kids.length <= 4) return { end: from, kids, arms: [] }
    const at = kids.map((kid) => spots[kid]!)
    const wide = Math.max(...at.map((p) => p.x)) - Math.min(...at.map((p) => p.x))
    const tall = Math.max(...at.map((p) => p.y)) - Math.min(...at.map((p) => p.y))
    const axis = wide > tall * 0.8 ? 'x' : 'y'
    const sorted = [...kids].sort((a, b) => spots[a]![axis] - spots[b]![axis] || a - b)
    const cut = Math.round(sorted.length * (0.42 + 0.16 * spread(kids[0]!)))
    const arms = [sorted.slice(0, cut), sorted.slice(cut)].map((group) => {
      const cx = group.reduce((sum, kid) => sum + spots[kid]!.x, 0) / group.length
      const highest = Math.min(...group.map((kid) => spots[kid]!.y))
      const cy = group.reduce((sum, kid) => sum + spots[kid]!.y, 0) / group.length
      const end = { x: mix(from.x, cx, 0.62), y: Math.max(from.y + 6, mix(from.y, mix(highest, cy, 0.35), 0.62)) }
      return fork(end, group)
    })
    return { end: from, kids: [], arms }
  }
  const forks = nodes.map((node) => fork(spots[node.index]!, children[node.index]!))

  // Widths come from the bottom up: a branch is as wide as everything below it needs.
  const armWidth = new Map<Arm, number>()
  const rootWidth = new Array<number>(total).fill(thin)
  const measure = (arm: Arm): number => {
    const width = Math.max(thin, join([...arm.kids.map((kid) => rootWidth[kid]!), ...arm.arms.map(measure)]))
    armWidth.set(arm, width)
    return width
  }
  for (let i = total - 1; i >= 0; i--) rootWidth[i] = Math.max(thin, measure(forks[i]!))

  /** Where a branch only hands over to one child at its tip, it ends as thin as that child. */
  const endWidth = (arm: Arm) => Math.max(thin * 0.9, Math.max(...arm.kids.map((kid) => rootWidth[kid]!)) * 1.05)

  const strands: Strand[] = []
  const knots: Knot[] = new Array<Knot>(total)
  const stretch = random(total)
  const crowd = smooth(120, 1100, total)

  const sample = (strand: number, t: number) => {
    const { points, body } = strands[strand]!
    const last = body - 1
    const at = clamp(t, 0, 1) * last
    const i = Math.min(last - 1, Math.floor(at))
    const f = at - i
    const read = (k: number) => mix(points[i * STRIDE + k]!, points[(i + 1) * STRIDE + k]!, f)
    const dir = unit(
      points[(i + 1) * STRIDE]! - points[i * STRIDE]!,
      points[(i + 1) * STRIDE + 1]! - points[i * STRIDE + 1]!,
    )
    return { x: read(0), y: read(1), r: read(2), grown: read(3), dir }
  }

  /** Draws one tapering, slightly wandering strand between two places. */
  const draw = (options: {
    node: number
    from: number
    start: Vec & { grown: number; dir: Vec }
    end: Vec
    endDir: Vec
    r0: number
    r1: number
    layer: number
    knot?: number
    /** Where along the strand the swelling sits, from 0 to 1. */
    knotAt?: number
    fine?: boolean
    wander?: number
  }): number => {
    const { node, from, start, end, endDir, r0, r1, layer, knot = 0, knotAt = 0.7, fine = false, wander = 1 } = options
    const reach = Math.hypot(end.x - start.x, end.y - start.y)
    const pull = reach * 0.95
    const steps = clamp(Math.round(reach / (fine ? 7 : 8)), fine ? 4 : 7, 90)
    const seed = Math.floor(stretch() * 1e6)
    const caps = fine || r1 < 0.4 ? [] : [0.5, 0.85, 1]
    const points = new Float32Array((steps + 1 + caps.length) * STRIDE)
    const side = unit(end.y - start.y, start.x - end.x)
    let grown = start.grown
    let along = 0
    let px = start.x
    let py = start.y
    const bulbWide = clamp((knot * 2.7 + 9) / Math.max(1, reach), 0.05, 0.3)
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const t2 = t * t
      const t3 = t2 * t
      const h1 = 2 * t3 - 3 * t2 + 1
      const h2 = t3 - 2 * t2 + t
      const h3 = -2 * t3 + 3 * t2
      const h4 = t3 - t2
      let x = h1 * start.x + h2 * pull * start.dir.x + h3 * end.x + h4 * pull * endDir.x
      let y = h1 * start.y + h2 * pull * start.dir.y + h3 * end.y + h4 * pull * endDir.y
      const loose = Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.7 * wander * Math.min(1, reach / 220)
      const sway = (wave((t * reach) / 170, seed) * 24 + wave((t * reach) / 62, seed + 4) * 6.5 + wave((t * reach) / 24, seed + 1) * 1.5) * loose
      x += side.x * sway
      y += side.y * sway
      const step = Math.hypot(x - px, y - py)
      along += step
      // Going down counts more than going sideways, so roots keep pace with the reader.
      grown += Math.max(0, y - py) * 0.75 + step * 0.35
      let r = mix(r0, r1, t ** 0.8)
      r *= 1 + wave((t * reach) / 19, seed + 2) * 0.13
      if (knot > 0) {
        // Swellings lean towards the plant: full shoulder, long tail.
        const d = (t - knotAt) / (t < knotAt ? bulbWide * 0.8 : bulbWide * 1.2)
        r += knot * Math.exp(-d * d * 1.6) * smooth(1, 0.94, t) * (1 + wave((t * reach) / 9, seed + 3) * 0.08)
      }
      points.set([x, y, r, grown, along], i * STRIDE)
      px = x
      py = y
    }
    caps.forEach((part, i) => {
      const at = (steps + 1 + i) * STRIDE
      const r = points[steps * STRIDE + 2]!
      points.set([end.x + endDir.x * r * part, end.y + endDir.y * r * part, r * Math.sqrt(1 - part * part), grown, along + r * part], at)
    })
    const size = Math.max(r0, knot * 1.4)
    strands.push({ node, from, start: start.grown, layer, points, body: steps + 1, fine, back: crowd * (1 - smooth(thin, thin * 5, size)) })
    return strands.length - 1
  }

  /** Grows the fork of one package, then hands over to its children. */
  const follow = (node: number, arm: Arm, strand: number) => {
    const layer = Math.min(nodes[node]!.depth, 15)
    const tip = sample(strand, 1)
    for (const next of arm.arms) {
      const width = armWidth.get(next)!
      const toward = unit(next.end.x - tip.x, next.end.y - tip.y)
      const made = draw({
        node,
        from: strand,
        start: { ...tip, dir: unit(tip.dir.x * 0.8 + toward.x * 0.5, tip.dir.y * 0.8 + toward.y * 0.5) },
        end: next.end,
        endDir: unit(toward.x, toward.y + 0.5),
        r0: width * 1.04,
        r1: next.arms.length > 0 ? Math.max(thin, width * 0.9) : endWidth(next),
        layer,
        wander: 0.8,
      })
      follow(node, next, made)
    }
    // The child most in line with the branch carries on from its end. The rest leave earlier, at the sides.
    const order = [...arm.kids].sort((a, b) => lean(b) - lean(a) || a - b)
    function lean(kid: number) {
      const to = unit(spots[kid]!.x - tip.x, spots[kid]!.y - tip.y)
      return to.x * tip.dir.x + to.y * tip.dir.y
    }
    order.forEach((kid, i) => sprout(kid, strand, i === 0 ? 1 : 1 - 0.13 * i - 0.04 * stretch()))
  }

  const sprout = (node: number, from: number, at: number) => {
    const base = sample(from, at)
    const spot = spots[node]!
    const toward = unit(spot.x - base.x, spot.y - base.y)
    const ahead = at === 1 ? 1 : 0.62
    grow(node, from, { x: base.x, y: base.y, grown: base.grown, dir: unit(base.dir.x * ahead + toward.x * 0.85, base.dir.y * ahead + toward.y * 0.85) }, base.r)
  }

  const grow = (node: number, from: number, start: Vec & { grown: number; dir: Vec }, limit: number) => {
    const spot = spots[node]!
    const arm = forks[node]!
    const isLeaf = children[node]!.length === 0
    const toward = unit(spot.x - start.x, spot.y - start.y)
    // The swelling sits a little before the end, so the strand runs on past it.
    const endDir = unit(toward.x * 0.75, toward.y * 0.75 + 0.55)
    const past = 14 + spot.r * 4.2
    const before = Math.hypot(spot.x - start.x, spot.y - start.y)
    const knotAt = clamp(before / (before + past), 0.35, 0.86)
    const end = { x: spot.x + endDir.x * past, y: spot.y + endDir.y * past }
    const r0 = Math.min(rootWidth[node]!, Math.max(thin, limit * 0.94))
    const layer = Math.min(nodes[node]!.depth, 15)
    const strand = draw({
      node,
      from,
      start,
      end,
      endDir,
      r0,
      r1: isLeaf ? 0.15 : arm.arms.length > 0 ? Math.max(thin * 0.9, armWidth.get(arm)! * 0.95) : endWidth(arm),
      layer,
      knot: spot.r,
      knotAt,
    })
    const middle = sample(strand, knotAt)
    knots[node] = { x: middle.x, y: middle.y, r: middle.r, strand, grown: middle.grown }
    follow(node, arm, strand)
    rootlets(node, strand, layer, isLeaf)
  }

  /** Fine hairs along a root. They belong to the same package and carry no data of their own. */
  const hairBudget = clamp(Math.round(2600 / total), 1, 16)
  const rootlets = (node: number, strand: number, layer: number, isLeaf: boolean) => {
    const amount = isLeaf ? hairBudget : Math.ceil(hairBudget * 0.6)
    for (let i = 0; i < amount; i++) {
      const base = sample(strand, 0.25 + 0.74 * stretch())
      const turn = (stretch() < 0.5 ? -1 : 1) * (0.5 + 0.7 * stretch())
      const dir = unit(
        base.dir.x * Math.cos(turn) - base.dir.y * Math.sin(turn),
        base.dir.x * Math.sin(turn) + base.dir.y * Math.cos(turn),
      )
      const length = (9 + 34 * stretch() ** 2.2 * Math.min(1.6, hairBudget / 5)) * (0.7 + 0.3 * area.room)
      draw({
        node,
        from: strand,
        start: { x: base.x, y: base.y, grown: base.grown, dir },
        end: { x: base.x + dir.x * length, y: base.y + dir.y * length + length * 0.3 },
        endDir: unit(dir.x, dir.y + 0.9),
        r0: clamp(base.r * 0.45, 0.3, 0.95),
        r1: 0.1,
        layer,
        fine: true,
        wander: 0.6,
      })
    }
  }

  // The first roots leave the plant side by side and fan out.
  const fan = [...top].sort((a, b) => spots[a]!.x - spots[b]!.x || a - b)
  const collar = clamp(join(fan.map((node) => rootWidth[node]!)) * 1.15, 5, 24)
  fan.forEach((node, i) => {
    const side = fan.length === 1 ? 0 : (i / (fan.length - 1)) * 2 - 1
    grow(node, -1, { x: area.crown + side * collar * 0.8, y: -3 + 5 * Math.abs(side), grown: 0, dir: unit(side * 1.25, 1 - Math.abs(side) * 0.45) }, Infinity)
  })

  return {
    width: area.width,
    left: area.left,
    right: area.right,
    crown: area.crown,
    depth: bands.at(-1)!.bottom,
    bands,
    strands,
    knots,
    longest: strands.reduce((most, strand) => Math.max(most, strand.points.at(-2)!), 0),
  }
}

/** The way from a package back to the plant: each strand, and how far along it the route goes. */
export function routeToPlant(layout: RootLayout, node: number): Map<number, number> {
  const route = new Map<number, number>()
  let until = Infinity
  for (let index = layout.knots[node]!.strand; index !== -1; ) {
    const strand = layout.strands[index]!
    route.set(index, Math.max(until, route.get(index) ?? 0))
    until = strand.start
    index = strand.from
  }
  return route
}
