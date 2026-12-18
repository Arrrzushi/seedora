import { STRIDE, type Points, type RootLayout } from './layout.ts'
import { random, wave } from './random.ts'

/** What a strip of mesh is made of. The shader paints each one its own way. */
export const KIND = { root: 0, hair: 1, stem: 2, leaf: 3, grass: 4, stone: 5, newLeaf: 6 } as const

export interface Shape {
  kind: number
  points: Points
}

/** Height of the soil surface at x. The shader uses the same three waves. */
export function surface(x: number): number {
  return Math.sin(x * 0.0071 + 1.3) * 5 + Math.sin(x * 0.0193 + 0.4) * 2.4 + Math.sin(x * 0.053) * 1.1
}

type Point = [x: number, y: number]

/** A strip along a curve, `steps` points long, with its half width given by `width`. */
function strip(steps: number, curve: (t: number) => Point, width: (t: number) => number): Points {
  const points = new Float32Array((steps + 1) * STRIDE)
  let along = 0
  let last = curve(0)
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const [x, y] = curve(t)
    along += Math.hypot(x - last[0], y - last[1])
    // For plant parts the fourth value is how far up the plant the point is, which is how much it sways.
    points.set([x, y, width(t), 0, along], i * STRIDE)
    last = [x, y]
  }
  return points
}

const bend = (from: Point, via: Point, to: Point) => (t: number): Point => [
  (1 - t) ** 2 * from[0] + 2 * t * (1 - t) * via[0] + t * t * to[0],
  (1 - t) ** 2 * from[1] + 2 * t * (1 - t) * via[1] + t * t * to[1],
]

/** The app: one young plant, drawn at `size` pixels tall. */
export function drawPlant(crown: number, size: number): Shape[] {
  const shapes: Shape[] = []
  const stem = (t: number): Point => [
    crown + (Math.sin(t * 3.1) * 0.055 + t * t * 0.07) * size,
    4 - t * size * 0.86,
  ]
  const stemWidth = (t: number) => size * (0.026 - 0.017 * t) + (1 - t) ** 8 * size * 0.03
  shapes.push({ kind: KIND.stem, points: strip(26, stem, stemWidth) })

  const leaf = (at: number, side: number, length: number, rise: number, kind: number) => {
    const base = stem(at)
    const reach = length * size
    const joint: Point = [base[0] + side * reach * 0.24, base[1] - reach * (0.16 + rise * 0.25)]
    const tip: Point = [base[0] + side * reach, base[1] - reach * rise]
    const via: Point = [base[0] + side * reach * 0.6, base[1] - reach * (rise * 0.8 + 0.34)]
    const stalk = bend(base, [base[0] + side * reach * 0.1, base[1] - reach * 0.04], joint)
    shapes.push({ kind: KIND.stem, points: strip(7, stalk, (t) => size * (0.011 - 0.003 * t)) })
    const blade = bend(joint, via, tip)
    const profile = (t: number) => {
      const body = Math.sin(Math.PI * t ** 0.72) ** 0.82
      return reach * 0.235 * body * (1 + wave(t * 7 + at * 9, 5) * 0.05) + 0.01
    }
    shapes.push({ kind, points: strip(22, blade, profile) })
  }
  leaf(0.3, -1, 0.52, 0.3, KIND.leaf)
  leaf(0.42, 1, 0.6, 0.42, KIND.leaf)
  leaf(0.62, -1, 0.44, 0.62, KIND.leaf)
  leaf(0.74, 1, 0.38, 0.75, KIND.leaf)
  leaf(0.97, -1, 0.23, 1.35, KIND.leaf)
  leaf(0.98, 1, 0.26, 1.25, KIND.leaf)
  // These two stay folded until the roots are funded.
  leaf(0.54, 1, 0.34, 0.12, KIND.newLeaf)
  leaf(0.84, -1, 0.3, 0.5, KIND.newLeaf)
  return shapes
}

export function drawGrass(width: number, crown: number): Shape[] {
  const next = random(41)
  const shapes: Shape[] = []
  for (let x = -40; x < width + 40; x += 3 + next() * 9) {
    const patch = 0.5 + 0.5 * wave(x / 70, 9)
    if (next() > 0.35 + patch * 0.6) continue
    const near = Math.min(1, Math.abs(x - crown) / 60)
    const tall = (4 + 15 * patch * next()) * (0.4 + 0.6 * near)
    const lean = (next() - 0.4) * tall * 0.9
    const y = surface(x)
    shapes.push({
      kind: KIND.grass,
      points: strip(4, bend([x, y + 3], [x + lean * 0.2, y - tall * 0.6], [x + lean, y - tall]), (t) => 1.25 * (1 - t) + 0.15),
    })
  }
  return shapes
}

/** Stones sit in the gaps between roots, and get bigger and more frequent towards bedrock. */
export function drawStones(layout: RootLayout): Shape[] {
  const next = random(977)
  const shapes: Shape[] = []
  const { width, depth, knots } = layout
  const amount = Math.round((width * depth) / 21000)
  for (let i = 0; i < amount; i++) {
    const x = next() * (width + 80) - 40
    const y = 90 + next() ** 0.75 * (depth + 420)
    const down = Math.min(1, y / (depth + 200))
    const a = (3 + 20 * next() ** 3) * (0.5 + down)
    // Bedrock carries the largest words on the page. Keep the stones out from behind them.
    if (y > depth + 60 && x < Math.max(width * 0.62, 380)) continue
    if (knots.some((knot) => Math.abs(knot.x - x) < a + knot.r + 7 && Math.abs(knot.y - y) < a * 0.7 + knot.r + 7)) continue
    const b = a * (0.45 + 0.3 * next())
    const tilt = (next() - 0.5) * 0.7
    const seed = Math.floor(next() * 1e5)
    const steps = a > 10 ? 16 : 10
    shapes.push({
      kind: KIND.stone,
      points: strip(
        steps,
        (t) => {
          const u = t * 2 - 1
          return [x + u * a * Math.cos(tilt), y + u * a * Math.sin(tilt)]
        },
        (t) => b * Math.max(0, 1 - Math.abs(t * 2 - 1) ** 2.6) ** 0.5 * (1 + wave(t * 4, seed) * 0.2),
      ),
    })
  }
  return shapes
}
