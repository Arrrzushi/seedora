import type { Band, RootLayout } from './layout.ts'
import type { Shape } from './plant.ts'

/** How the world sits on the screen: the world point at the top left corner, and the zoom. */
export interface View {
  x: number
  y: number
  scale: number
}

export interface Frame {
  view: View
  time: number
  grow: number
  /** 0 when nothing is chosen, 1 when everything off the chosen route has stepped back. */
  dim: number
  front: number
  vital: number
  sway: number
}

/**
 * Eight numbers per strand:
 * fragile, funded, carrying, chosen, carrying until, chosen until, seed, how far back.
 */
export const STATE = 8

export interface World {
  layout: RootLayout
  stones: Shape[]
  plant: Shape[]
  bands: Band[]
}

export interface Renderer {
  resize: (width: number, height: number, dpr: number) => void
  setWorld: (world: World) => void
  setState: (state: Float32Array) => void
  draw: (frame: Frame) => void
  destroy: () => void
}
