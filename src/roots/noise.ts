import { random } from './random.ts'

export const NOISE_SIZE = 256

/** One small tile of noise that repeats without a seam. The shaders read it at many sizes. */
export function makeNoise(): Uint8Array {
  const size = NOISE_SIZE
  const out = new Uint8Array(size * size * 4)

  // Gradient noise. Plain value noise shows its grid once it is stretched over a whole screen.
  const layer = (channel: number, cells: number, octaves: number, seed: number, gain: number) => {
    const sum = new Float32Array(size * size)
    for (let octave = 0, n = cells, amp = 1; octave < octaves && n <= size / 2; octave++, n *= 2, amp *= 0.55) {
      const next = random(seed + octave)
      const turn = Float32Array.from({ length: n * n }, () => next() * Math.PI * 2)
      const gx = turn.map(Math.cos)
      const gy = turn.map(Math.sin)
      for (let y = 0; y < size; y++) {
        const sy = (y / size) * n
        const y0 = Math.floor(sy)
        const y1 = (y0 + 1) % n
        const fy = sy - y0
        const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
        for (let x = 0; x < size; x++) {
          const sx = (x / size) * n
          const x0 = Math.floor(sx)
          const x1 = (x0 + 1) % n
          const fx = sx - x0
          const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
          const dot = (ix: number, iy: number, dx: number, dy: number) => gx[iy * n + ix]! * dx + gy[iy * n + ix]! * dy
          const above = dot(x0, y0, fx, fy) * (1 - u) + dot(x1, y0, fx - 1, fy) * u
          const below = dot(x0, y1, fx, fy - 1) * (1 - u) + dot(x1, y1, fx - 1, fy - 1) * u
          sum[y * size + x]! += amp * (above * (1 - v) + below * v)
        }
      }
    }
    for (let i = 0; i < sum.length; i++) out[i * 4 + channel] = Math.max(0, Math.min(255, 128 + sum[i]! * gain * 255))
  }

  layer(0, 6, 5, 11, 0.85)
  layer(1, 6, 5, 53, 0.85)
  layer(2, 48, 2, 97, 0.95)
  layer(3, 24, 2, 131, 0.95)
  return out
}
