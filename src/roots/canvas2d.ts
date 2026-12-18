import { STRIDE, type Points } from './layout.ts'
import { KIND } from './plant.ts'
import { STATE, type Renderer, type World } from './renderer.ts'
import { tonesFor } from './webgl.ts'

const SHAPE_COLOUR: Record<number, string> = {
  [KIND.stem]: '#6d7650',
  [KIND.leaf]: '#5f7048',
  [KIND.newLeaf]: '#93e03f',
  [KIND.grass]: '#7c8861',
  [KIND.stone]: '#5d5a55',
}

/** Same roots, plainer paint. Used when a browser has no WebGL 2. */
export function canvasRenderer(canvas: HTMLCanvasElement): Renderer {
  const ctx = canvas.getContext('2d')!
  let world: World | null = null
  let state = new Float32Array(0)
  let dpr = 1

  const fill = (points: Points, grow: number, least: number) => {
    const last = points.length / STRIDE - 1
    const left: [number, number][] = []
    const right: [number, number][] = []
    for (let i = 0; i <= last; i++) {
      const at = i * STRIDE
      if (points[at + 3]! > grow) break
      const a = Math.max(0, i - 1) * STRIDE
      const b = Math.min(last, i + 1) * STRIDE
      const dx = points[b]! - points[a]!
      const dy = points[b + 1]! - points[a + 1]!
      const size = (Math.hypot(dx, dy) || 1) / Math.max(least, points[at + 2]!)
      left.push([points[at]! - dy / size, points[at + 1]! + dx / size])
      right.push([points[at]! + dy / size, points[at + 1]! - dx / size])
    }
    if (left.length < 2) return
    ctx.beginPath()
    for (const [x, y] of left) ctx.lineTo(x, y)
    for (const [x, y] of right.reverse()) ctx.lineTo(x, y)
    ctx.fill()
  }

  return {
    resize(width, height, nextDpr) {
      dpr = nextDpr
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    },
    setWorld(next) {
      world = next
    },
    setState(next) {
      state = next.slice()
    },
    draw({ view, grow, dim, front, vital }) {
      if (!world) return
      const { layout, bands } = world
      const scale = view.scale * dpr
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = '#c6dbe3'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale)
      const wide = canvas.width / scale
      tonesFor(bands).forEach((tone, i) => {
        ctx.fillStyle = `rgb(${tone.join(' ')})`
        const top = i === 0 ? 0 : bands[i - 1]!.bottom
        ctx.fillRect(view.x, top, wide, (bands[i]?.bottom ?? 1e5) - top + 1)
      })
      const least = 0.5 / view.scale
      for (const shape of world.stones) {
        ctx.fillStyle = SHAPE_COLOUR[shape.kind]!
        fill(shape.points, Infinity, 0)
      }
      const order = layout.strands.map((_, i) => i).sort((a, b) => layout.strands[b]!.layer - layout.strands[a]!.layer)
      for (const i of order) {
        const strand = layout.strands[i]!
        const [fragile, funded, carrying, chosen] = state.subarray(i * STATE, i * STATE + 4)
        const lit = strand.start > front && (funded! > 0.5 || carrying! > 0.5)
        ctx.fillStyle = lit ? '#93e03f' : fragile! > 0.5 ? '#c9794a' : '#e8d8c3'
        ctx.globalAlpha = (strand.fine ? 0.5 : 1) * (1 - dim * (1 - chosen!) * 0.7)
        fill(strand.points, grow, least)
      }
      ctx.globalAlpha = 1
      for (const shape of world.plant) {
        if (shape.kind === KIND.newLeaf && vital < 0.5) continue
        ctx.fillStyle = SHAPE_COLOUR[shape.kind]!
        fill(shape.points, Infinity, 0)
      }
    },
    destroy() {
      world = null
    },
  }
}
