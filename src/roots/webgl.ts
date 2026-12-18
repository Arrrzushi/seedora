import { STRIDE, type Band, type Points } from './layout.ts'
import { makeNoise, NOISE_SIZE } from './noise.ts'
import { KIND } from './plant.ts'
import type { Frame, Renderer, World } from './renderer.ts'
import { BEDROCK, SOIL_FRAGMENT, SOIL_VERTEX, STRATA, STRIP_FRAGMENT, STRIP_VERTEX } from './shaders.ts'

const PER_VERTEX = 10
const STRANDS_PER_ROW = 512

interface Range {
  start: number
  count: number
}

interface Mesh {
  vertices: Float32Array
  indices: Uint32Array
  stones: Range
  layers: { fine: Range; solid: Range }[]
  plant: Range
}

/** Which soil each stratum gets. Shallow trees skip some, so every tree still reaches the blue clay. */
export function tonesFor(bands: Band[]): (readonly [number, number, number])[] {
  const picked = bands.map((_, i) => STRATA[Math.round((i / Math.max(1, bands.length - 1)) * (STRATA.length - 1))]!)
  return [...picked, BEDROCK]
}

function buildMesh(world: World): Mesh {
  const { strands } = world.layout
  const all = [...world.stones, ...world.plant]
  const points = strands.reduce((sum, strand) => sum + strand.points.length, 0) + all.reduce((sum, shape) => sum + shape.points.length, 0)
  const vertices = new Float32Array((points / STRIDE) * 2 * PER_VERTEX)
  const indices = new Uint32Array((points / STRIDE) * 6)
  let vertex = 0
  let index = 0

  const add = (strip: Points, strand: number, kind: number) => {
    const last = strip.length / STRIDE - 1
    for (let i = 0; i <= last; i++) {
      const a = Math.max(0, i - 1) * STRIDE
      const b = Math.min(last, i + 1) * STRIDE
      const dx = strip[b]! - strip[a]!
      const dy = strip[b + 1]! - strip[a + 1]!
      const size = Math.hypot(dx, dy) || 1
      const at = i * STRIDE
      for (const side of [-1, 1]) {
        vertices.set(
          [strip[at]!, strip[at + 1]!, (-dy / size) * side, (dx / size) * side, strip[at + 2]!, strip[at + 3]!, strip[at + 4]!, side, strand, kind],
          vertex * PER_VERTEX,
        )
        vertex++
      }
      if (i > 0) {
        indices.set([vertex - 4, vertex - 3, vertex - 2, vertex - 3, vertex - 1, vertex - 2], index)
        index += 6
      }
    }
  }
  const range = (fill: () => void): Range => {
    const start = index
    fill()
    return { start, count: index - start }
  }

  const stones = range(() => world.stones.forEach((shape) => add(shape.points, 0, shape.kind)))
  // Deep roots first, so each one tucks in behind the root it grows from.
  const layers: Mesh['layers'] = []
  const deepest = strands.reduce((most, strand) => Math.max(most, strand.layer), 0)
  for (let layer = deepest; layer >= 1; layer--) {
    const draw = (fine: boolean) => () =>
      strands.forEach((strand, i) => {
        if (strand.layer === layer && strand.fine === fine) add(strand.points, i, fine ? KIND.hair : KIND.root)
      })
    layers.push({ fine: range(draw(true)), solid: range(draw(false)) })
  }
  const plant = range(() => world.plant.forEach((shape) => add(shape.points, 0, shape.kind)))
  return { vertices, indices: indices.slice(0, index), stones, layers, plant }
}

type Uniforms = Record<string, WebGLUniformLocation | null>

function makeProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): { program: WebGLProgram; at: Uniforms } {
  const program = gl.createProgram()
  const shaders = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map((type, i) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, i === 0 ? vertex : fragment)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    return shader
  })
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(shaders.map((shader) => gl.getShaderInfoLog(shader)).join('\n') || 'Shader did not link')
  }
  const at: Uniforms = {}
  const total = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
  for (let i = 0; i < total; i++) {
    const { name } = gl.getActiveUniform(program, i)!
    at[name.replace('[0]', '')] = gl.getUniformLocation(program, name)
  }
  return { program, at }
}

/** Returns null when this browser has no WebGL 2, so the caller can draw another way. */
export function webglRenderer(canvas: HTMLCanvasElement, onRestored: () => void): Renderer | null {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' })
  if (!context) return null
  const gl = context

  let soil: ReturnType<typeof makeProgram>
  let strip: ReturnType<typeof makeProgram>
  let noise: WebGLTexture
  let stateTexture: WebGLTexture
  let array: WebGLVertexArrayObject
  let mesh: Mesh | null = null
  let world: World | null = null
  let state = new Float32Array(0)
  let rows = 0
  let width = 1
  let height = 1
  let dpr = 1

  const setup = () => {
    soil = makeProgram(gl, SOIL_VERTEX, SOIL_FRAGMENT)
    strip = makeProgram(gl, STRIP_VERTEX, STRIP_FRAGMENT)
    noise = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, noise)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NOISE_SIZE, NOISE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, makeNoise())
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    stateTexture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, stateTexture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }

  const upload = () => {
    if (!world) return
    mesh = buildMesh(world)
    array = gl.createVertexArray()
    gl.bindVertexArray(array)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW)
    const sizes = [2, 2, 4, 2]
    let offset = 0
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, PER_VERTEX * 4, offset * 4)
      offset += size
    })
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    rows = 0
  }

  const lost = (event: Event) => event.preventDefault()
  const restored = () => {
    setup()
    upload()
    onRestored()
  }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restored)
  setup()

  const shared = (at: Uniforms, frame: Frame) => {
    const scale = frame.view.scale * dpr
    gl.uniform2f(at.uView!, width, height)
    gl.uniform2f(at.uOrigin!, -frame.view.x * scale, -frame.view.y * scale)
    gl.uniform1f(at.uScale!, scale)
    gl.uniform1f(at.uTime!, frame.time)
    gl.uniform1f(at.uDpr!, dpr)
    gl.uniform1i(at.uNoise!, 0)
  }

  return {
    resize(nextWidth, nextHeight, nextDpr) {
      dpr = nextDpr
      width = Math.max(1, Math.round(nextWidth * dpr))
      height = Math.max(1, Math.round(nextHeight * dpr))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      gl.viewport(0, 0, width, height)
    },
    setWorld(next) {
      if (mesh) gl.deleteVertexArray(array)
      world = next
      upload()
    },
    setState(next) {
      // The texture is a whole number of rows, so pad the last one.
      const need = Math.ceil(next.length / 8 / STRANDS_PER_ROW)
      const size = need * STRANDS_PER_ROW * 8
      if (state.length !== size) state = new Float32Array(size)
      state.set(next)
      gl.bindTexture(gl.TEXTURE_2D, stateTexture)
      if (rows !== need) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, STRANDS_PER_ROW * 2, need, 0, gl.RGBA, gl.FLOAT, state)
        rows = need
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, STRANDS_PER_ROW * 2, need, gl.RGBA, gl.FLOAT, state)
      }
    },
    draw(frame) {
      if (!world || !mesh || gl.isContextLost()) return
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, noise)
      gl.disable(gl.BLEND)
      gl.useProgram(soil.program)
      shared(soil.at, frame)
      const tones = tonesFor(world.bands)
      const edges = new Float32Array(9)
      const colours = new Float32Array(27)
      tones.forEach((tone, i) => {
        edges[i] = i === 0 ? -1e6 : world!.bands[i - 1]!.bottom
        colours.set(tone.map((channel) => channel / 255), i * 3)
      })
      gl.uniform1i(soil.at.uBands!, tones.length)
      gl.uniform1fv(soil.at.uEdges!, edges)
      gl.uniform3fv(soil.at.uTones!, colours)
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      gl.enable(gl.BLEND)
      gl.useProgram(strip.program)
      shared(strip.at, frame)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, stateTexture)
      gl.uniform1i(strip.at.uState!, 1)
      gl.uniform1f(strip.at.uGrow!, frame.grow)
      gl.uniform1f(strip.at.uDim!, frame.dim)
      gl.uniform1f(strip.at.uFront!, frame.front)
      gl.uniform1f(strip.at.uVital!, frame.vital)
      gl.uniform1f(strip.at.uSway!, frame.sway)
      gl.bindVertexArray(array)
      const part = (range: Range, shadow: boolean) => {
        if (range.count === 0) return
        gl.uniform1f(strip.at.uShadow!, shadow ? 1 : 0)
        gl.drawElements(gl.TRIANGLES, range.count, gl.UNSIGNED_INT, range.start * 4)
      }
      part(mesh.stones, true)
      part(mesh.stones, false)
      for (const layer of mesh.layers) {
        part(layer.solid, true)
        part(layer.fine, false)
        part(layer.solid, false)
      }
      part(mesh.plant, false)
      gl.bindVertexArray(null)
    },
    destroy() {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      if (mesh) gl.deleteVertexArray(array)
      gl.deleteProgram(soil.program)
      gl.deleteProgram(strip.program)
      gl.deleteTexture(noise)
      gl.deleteTexture(stateTexture)
      mesh = null
    },
  }
}
