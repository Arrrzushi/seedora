import { pathToApp, type Graph } from '../engine/graph.ts'
import type { Area, RootLayout } from '../roots/layout.ts'
import { RootScene } from '../roots/scene.ts'
import type { View } from '../roots/renderer.ts'

export interface Label {
  node: number
  text: string
  thin: boolean
}

export interface GroundEvents {
  onHover: (node: number | null, x: number, y: number) => void
  onPick: (node: number) => void
}

export interface Places {
  /** The element whose top edge is the soil line. */
  soil: HTMLElement
  /** The section where the camera pulls back to show the whole plant. */
  fund: HTMLElement
  /** The part of the screen the pulled back plant has to itself. */
  pane: HTMLElement
  labels: HTMLElement
  /** The words over bedrock. They clear out before the roots slide up behind them. */
  finding: () => HTMLElement | null
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const PHONE = 900

/** Where the roots may grow at this window width. Wide screens keep a margin on the left for notes. */
export function areaFor(width: number): Area {
  if (width < PHONE) {
    return { width, left: 14, right: width - 14, crown: width * 0.64, minBand: 220, minFirst: 620, room: clamp(0.34 + width / 2600, 0.45, 0.75) }
  }
  const left = Math.max(340, width * 0.25)
  const right = Math.min(width - 40, left + 1320)
  return { width, left, right, crown: left + (right - left) * 0.5, minBand: 190, minFirst: 400, room: 1 }
}

export const plantSizeFor = (width: number) => (width < PHONE ? 118 : clamp(width * 0.14, 140, 210))

/**
 * Keeps the canvas, the camera and the names on the roots in step with the page.
 * Everything that moves is drawn in one animation frame loop, which stops when nothing changes.
 */
export class Ground {
  private readonly scene: RootScene
  private readonly places: Places
  private readonly events: GroundEvents
  private graph: Graph | null = null
  private plant = 0
  private width = 0
  private height = 0
  private labels: { node: number; element: HTMLElement; width: number }[] = []
  private frame = 0
  private last = 0
  private pointer: { x: number; y: number } | null = null
  private hovered: number | null = null
  private onRoute: Set<number> | null = null
  private waiting: (() => void) | null = null
  private readonly stopListening: () => void

  constructor(canvas: HTMLCanvasElement, places: Places, events: GroundEvents) {
    this.scene = new RootScene(canvas)
    this.places = places
    this.events = events
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const setCalm = () => {
      this.scene.calm = reduced.matches
    }
    setCalm()

    const off = new AbortController()
    const on = { signal: off.signal, passive: true }
    reduced.addEventListener('change', setCalm, on)
    window.addEventListener('scroll', () => this.wake(), on)
    window.addEventListener('pointermove', (event) => this.onMove(event), on)
    window.addEventListener('pointerdown', (event) => this.onDown(event), on)
    window.addEventListener('click', (event) => this.onClick(event), on)
    document.documentElement.addEventListener('pointerleave', () => this.point(null), on)
    this.stopListening = () => off.abort()
  }

  destroy(): void {
    cancelAnimationFrame(this.frame)
    this.stopListening()
    this.scene.destroy()
  }

  /** Lays the roots out for this window. The old ones draw back into the plant first. */
  async show(graph: Graph): Promise<RootLayout> {
    if (this.graph !== graph) this.setLabels([])
    if (this.graph && this.graph !== graph && !this.scene.hidden) {
      this.scene.withdraw()
      this.wake()
      await new Promise<void>((done) => {
        this.waiting?.()
        this.waiting = done
      })
    }
    const first = this.graph === null
    this.graph = graph
    const layout = this.arrange()
    if (first) this.scene.startAt(Math.max(0, this.height - this.places.soil.getBoundingClientRect().top) * 0.6)
    return layout
  }

  resize(): { graph: Graph; layout: RootLayout } | null {
    const width = document.documentElement.clientWidth
    const { innerHeight } = window
    const widthChanged = width !== this.width
    if (!widthChanged && innerHeight === this.height) return null
    this.width = width
    this.height = innerHeight
    this.scene.resize(width, innerHeight)
    this.wake()
    // Phones change the window height every time the address bar slides away. The roots need not care.
    return widthChanged && this.graph ? { graph: this.graph, layout: this.arrange() } : null
  }

  private arrange(): RootLayout {
    this.plant = plantSizeFor(this.width)
    const layout = this.scene.setGraph(this.graph!, areaFor(this.width), this.plant)
    this.scene.stir(1)
    this.wake()
    return layout
  }

  setFragile(of: (node: number) => number): void {
    this.scene.setFragile(of)
    this.wake()
  }

  setFunded(nodes: Set<number>): void {
    this.scene.setFunded(nodes)
    this.wake()
  }

  choose(nodes: readonly number[]): void {
    this.scene.choose(nodes)
    // With one way up lit, only the names along it are worth reading.
    this.onRoute = nodes.length === 0 || !this.graph ? null : new Set(nodes.flatMap((node) => pathToApp(this.graph!.nodes, node)))
    this.wake()
  }

  setLabels(labels: Label[]): void {
    const { labels: holder } = this.places
    holder.replaceChildren()
    this.labels = labels.map(({ node, text, thin }) => {
      const element = document.createElement('span')
      element.textContent = text
      element.className = thin ? 'root-name is-thin' : 'root-name'
      holder.append(element)
      return { node, element, width: element.offsetWidth }
    })
    this.wake()
  }

  /** Where to scroll so that this package's root is in the middle of the screen. */
  scrollFor(node: number): number {
    const knot = this.scene.layout!.knots[node]!
    return Math.max(0, this.soilTop() + knot.y - this.height * 0.5)
  }

  private soilTop(): number {
    return this.places.soil.getBoundingClientRect().top + window.scrollY
  }

  /** The page scrolls the camera down. At the funding section it pulls back until the whole plant fits. */
  private camera(): { view: View; back: number } {
    const layout = this.scene.layout!
    const down: View = { x: 0, y: -this.places.soil.getBoundingClientRect().top, scale: 1 }
    const travel = this.height * 0.85
    const raw = clamp(1 - this.places.fund.getBoundingClientRect().top / travel, 0, 1)
    if (raw === 0) return { view: down, back: 0 }
    const back = this.scene.calm ? (raw > 0.5 ? 1 : 0) : raw * raw * (3 - 2 * raw)

    const pane = this.places.pane.getBoundingClientRect()
    const bar = 64
    const top = this.plant * 1.24
    const fits = Math.min((pane.width - 24) / (layout.right - layout.left + 30), (pane.height - bar - 22) / (layout.depth + top + 20), 1)
    // On a phone the whole tree would be a sliver, so it stops at the plant and the roots just under it.
    const scale = this.width < PHONE ? Math.max(fits, 0.4) : fits
    const whole: View = {
      x: (layout.left + layout.right) / 2 - (pane.left + pane.width / 2) / scale,
      y: -top - bar / scale,
      scale,
    }
    // Zoom around the one point that stays still between the two views, so it never slides sideways.
    const zoom = scale ** back
    const turn = 1 - 1 / scale
    if (Math.abs(turn) < 0.03) {
      const t = back
      return { view: { x: down.x + (whole.x - down.x) * t, y: down.y + (whole.y - down.y) * t, scale: zoom }, back }
    }
    const fx = (whole.x - down.x) / turn
    const fy = (whole.y - down.y) / turn
    return { view: { x: down.x + fx - fx / zoom, y: down.y + fy - fy / zoom, scale: zoom }, back }
  }

  wake(): void {
    if (this.frame !== 0 || !this.scene.layout) return
    this.last = performance.now()
    this.frame = requestAnimationFrame(this.step)
  }

  private readonly step = (now: number) => {
    this.frame = 0
    const { layout } = this.scene
    if (!layout) return
    const dt = Math.min(0.12, (now - this.last) / 1000)
    this.last = now

    const { view, back } = this.camera()
    this.scene.setView(view)
    const finding = this.places.finding()
    if (finding) finding.style.opacity = clamp(1.25 - back * 5, 0, 1).toFixed(2)
    if (!this.waiting) {
      const bottom = view.y + this.height / view.scale
      this.scene.growTo(back > 0.2 ? layout.longest + 200 : Math.max(0, bottom) * 1.18 + 40)
    }
    const moving = this.scene.tick(dt)
    this.placeLabels(view)
    this.look()
    if (this.waiting && (this.scene.hidden || this.scene.calm)) {
      this.waiting()
      this.waiting = null
    }
    if (moving && this.frame === 0) this.frame = requestAnimationFrame(this.step)
  }

  /** Phones get fewer names, further apart. */
  private get labelGap(): number {
    return this.width < PHONE ? 46 : 19
  }

  private placeLabels(view: View): void {
    const { knots } = this.scene.layout!
    const taken: { x: number; y: number; w: number }[] = []
    // On a phone the notes lie over the roots, so names keep out from under them.
    const notes = this.width < PHONE ? [...document.querySelectorAll('.note-plate')].map((note) => note.getBoundingClientRect()) : []
    for (const { node, element, width } of this.labels) {
      const knot = knots[node]!
      const y = (knot.y - view.y) * view.scale
      let x = (knot.x - view.x) * view.scale + knot.r * view.scale + 12
      if (x + width > this.width - 8) x = (knot.x - view.x) * view.scale - knot.r * view.scale - 12 - width
      const clash = taken.some((box) => Math.abs(box.y - y) < this.labelGap && x < box.x + box.w + 8 && box.x < x + width + 8)
      const under = notes.some((note) => x < note.right + 6 && y > note.top - 14 && y < note.bottom + 14)
      const shown = view.scale > 0.8 && y > 40 && y < this.height + 20 && this.scene.grown > knot.grown + 30 && !clash && !under && (this.onRoute?.has(node) ?? true)
      if (shown) taken.push({ x, y, w: width })
      element.style.transform = `translate(${x.toFixed(1)}px, ${(y - 10).toFixed(1)}px)`
      element.style.opacity = shown ? '1' : '0'
    }
  }

  private static overGround(event: Event): boolean {
    const target = event.target
    return target instanceof Element && target.closest('[data-ground]') !== null && target.closest('a, button, input, label, [data-solid]') === null
  }

  private onMove(event: PointerEvent): void {
    if (event.pointerType === 'touch') return
    this.point(Ground.overGround(event) ? { x: event.clientX, y: event.clientY } : null)
    if (event.clientY < this.places.soil.getBoundingClientRect().top) this.scene.stir(0.7)
    this.wake()
  }

  private point(at: { x: number; y: number } | null): void {
    this.pointer = at
    this.look()
  }

  /** The roots also move under a pointer that holds still, so this runs on every frame. */
  private look(): void {
    const found = this.pointer ? this.scene.pick(this.pointer.x, this.pointer.y, 11) : null
    if (found === this.hovered && found === null) return
    this.hovered = found
    this.events.onHover(found, this.pointer?.x ?? 0, this.pointer?.y ?? 0)
  }

  private down = { x: 0, y: 0 }
  private onDown(event: PointerEvent): void {
    this.down = { x: event.clientX, y: event.clientY }
  }

  private onClick(event: MouseEvent): void {
    if (!Ground.overGround(event)) return
    if (Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y) > 8) return
    const touch = window.matchMedia('(pointer: coarse)').matches
    const found = this.scene.pick(event.clientX, event.clientY, touch ? 26 : 13)
    if (found !== null) this.events.onPick(found)
  }
}
