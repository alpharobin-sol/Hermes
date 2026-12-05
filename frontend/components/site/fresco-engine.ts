// The hero's fresco in WebGL2, with depth. At rest the canvas draws the painting as the static image shows it, so
// nothing changes on load. Only the pointer moves it: the painting turns a little toward it (each pixel shifted by
// its depth, from a depth map made once with Depth Anything V2 Small), under it the painting turns into a four-tone
// ordered dither with a grainy rim, and its wake leaves dither and grain that fade back to colour. Nothing renders
// while nothing moves, or offscreen, and a slow device drops to fewer pixels.

import { coverPoint } from "./fresco-geometry"

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uImg;
uniform sampler2D uDepth;
uniform float uDepthOn;
uniform vec2 uRes;
uniform vec2 uImgSize;
uniform vec2 uPos;
uniform float uZoom;
uniform vec2 uTilt;
uniform float uDpr;
uniform float uCell;
uniform float uTime;
uniform vec3 uTone[4];
uniform vec3 uSpark;
uniform vec4 uTrail[24];
uniform int uTrailN;
uniform vec3 uLight;
uniform float uRadius;
uniform vec3 uMark;
out vec4 o;

const float FOCUS = .35;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float bayer2(vec2 a) { a = floor(a); return fract(a.x * .5 + a.y * a.y * .75); }
float bayer4(vec2 a) { return bayer2(.5 * a) * .25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(.5 * a) * .25 + bayer2(a); }

// An image point moved by its depth: near figures toward the pointer, the sky a little away
vec2 tilt(vec2 ip) {
  float d = texture(uDepth, ip / uImgSize).r * uDepthOn;
  return ip - uTilt * (d - FOCUS) * uImgSize;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float s = max(uRes.x / uImgSize.x, uRes.y / uImgSize.y) * uZoom;
  vec2 off = (uRes - uImgSize * s) * uPos;
  vec2 ip = (p - off) / s;

  // Cells sit on the painting, not the screen
  float ci = uCell * uDpr / s;
  vec2 cell = floor(ip / ci);
  vec2 cImage = (cell + .5) * ci;
  vec2 c = cImage * s + off;

  float w = 0.;
  for (int i = 0; i < 24; i++) {
    if (i >= uTrailN) break;
    vec4 t = uTrail[i];
    vec2 d = c - t.xy;
    w += t.w * exp(-dot(d, d) / (t.z * t.z));
  }
  w = clamp(w, 0., 1.);

  float tick = floor(uTime * 24.);
  float n = hash(cell + tick * 1.37);
  vec2 jit = vec2(hash(cell + tick), hash(cell.yx - tick * 1.7)) - .5;

  vec2 uv = tilt(cImage + jit * w * 26. * uDpr / s) / uImgSize;
  float l = dot(texture(uImg, uv).rgb, vec3(.299, .587, .114));
  float lb = dot(textureLod(uImg, uv, 4.).rgb, vec3(.299, .587, .114));
  l = smoothstep(0., .8, l + (l - lb) * .6);

  vec2 dl = c - uLight.xy;
  float pool = uLight.z * exp(-dot(dl, dl) / (uRadius * uRadius));

  float thr = mix(bayer8(cell) + .5 / 64., n, w);
  float t = clamp(l, 0., .999) * 3.;
  float i = floor(t);
  float k = i + step(thr, t - i);
  vec3 dither = k < .5 ? uTone[0] : k < 1.5 ? uTone[1] : k < 2.5 ? uTone[2] : uTone[3];
  float spark = step(1. - .16 * w, hash(cell * 1.91 + tick * 2.3)) * step(.05, w);
  dither = mix(dither, uSpark, spark);

  // The dither shows only under the pointer and in its wake. Its rim is grain: each cell turns over by chance,
  // more often nearer the pointer.
  vec2 q = tilt(ip);
  vec3 paint = texture(uImg, q / uImgSize).rgb;
  float under = clamp(pool * 1.6 + w, 0., 1.);
  vec3 col = mix(paint, dither, step(hash(cell * 2.7 + tick * .9) + .001, under));

  // The Hermes mark over Apollo stays as it is
  float mark = 1. - smoothstep(uMark.z - 1.5, uMark.z, distance(q, uMark.xy));
  o = vec4(mix(col, paint, mark), 1.);
}`

export type Tones = [string, string, string, string]

export interface FrescoOptions {
  position: [number, number] // object-position, as fractions
  mark: [number, number, number] // the mark's centre and radius, as fractions of the image's width
  tones: Tones
  spark: string
  depth?: string // the depth map's URL: white near, black far
  onLost?: () => void
}

export interface Fresco {
  // Image fractions to CSS px inside the canvas, moved by their depth like the painting, for pins that ride it
  project(fx: number, fy: number): { x: number; y: number }
  onFrame(fn: () => void): void
  setTones(tones: Tones, spark: string): void
  destroy(): void
}

const TRAIL = 24
const TRAIL_MS = 280 // the wake fades back to colour in under 300ms, like every motion on the site
const EASE_MS = 45 // the light and the turn follow the pointer on this time constant: settled within 300ms
const CELL = 2 // CSS px
const TILT = [0.036, 0.022] // how far the painting turns, as fractions of its size per unit of depth
const ZOOM = 0.03 // the room the turn needs at the edges
const FOCUS = 0.35
const SLOW_MS = 28 // frames slower than this, on average, drop the canvas to fewer pixels

function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16)
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}

// Returns null when WebGL2 isn't there; the static image stays.
export function mountFresco(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  pointerTarget: HTMLElement,
  options: FrescoOptions
): Fresco | null {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" })
  if (!gl) return null

  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    return shader
  }
  const program = gl.createProgram()!
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT))
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const attribute = gl.getAttribLocation(program, "a")
  gl.enableVertexAttribArray(attribute)
  gl.vertexAttribPointer(attribute, 2, gl.FLOAT, false, 0, 0)

  const texture = (unit: number, source: TexImageSource | null, mipmaps: boolean) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
    if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  texture(0, image, true)
  texture(1, null, false)

  const names = ["uImg", "uDepth", "uDepthOn", "uRes", "uImgSize", "uPos", "uZoom", "uTilt", "uDpr", "uCell", "uTime", "uTone", "uSpark", "uTrail", "uTrailN", "uLight", "uRadius", "uMark"] as const
  const u = Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)])) as Record<(typeof names)[number], WebGLUniformLocation | null>

  const img = { w: image.naturalWidth, h: image.naturalHeight }
  let tones = options.tones.flatMap(rgb)
  let spark = rgb(options.spark)
  let dpr = 1
  let maxDpr = Math.min(window.devicePixelRatio || 1, 2)
  let W = 1
  let H = 1
  const trail: { x: number; y: number; t: number }[] = []
  const trailData = new Float32Array(TRAIL * 4)
  const light = { x: 0, y: 0, s: 0, target: 0 }
  const lean = { x: 0, y: 0, tx: 0, ty: 0 } // the pointer, from -0.5 to 0.5 across the canvas, eased
  let depth: { data: Uint8ClampedArray; w: number; h: number } | null = null
  const t0 = performance.now()
  let raf = 0
  let last = 0
  const slow: number[] = []
  let visible = true
  let destroyed = false
  const frameListeners = new Set<() => void>()

  const zoom = () => 1 + ZOOM * light.s

  function draw(now: number) {
    gl!.uniform1i(u.uImg, 0)
    gl!.uniform1i(u.uDepth, 1)
    gl!.uniform1f(u.uDepthOn, depth ? 1 : 0)
    gl!.uniform2f(u.uRes, W, H)
    gl!.uniform2f(u.uImgSize, img.w, img.h)
    gl!.uniform2f(u.uPos, options.position[0], options.position[1])
    gl!.uniform1f(u.uZoom, zoom())
    gl!.uniform2f(u.uTilt, lean.x * TILT[0] * light.s, lean.y * TILT[1] * light.s)
    gl!.uniform1f(u.uDpr, dpr)
    gl!.uniform1f(u.uCell, CELL)
    gl!.uniform1f(u.uTime, (now - t0) / 1000)
    gl!.uniform3fv(u.uTone, tones)
    gl!.uniform3fv(u.uSpark, spark)
    trailData.fill(0)
    trail.forEach((point, i) => {
      const age = (now - point.t) / TRAIL_MS
      trailData.set([point.x * dpr, point.y * dpr, (24 + 46 * age) * dpr, Math.max(0, 1 - age) ** 1.5], i * 4)
    })
    gl!.uniform4fv(u.uTrail, trailData)
    gl!.uniform1i(u.uTrailN, trail.length)
    gl!.uniform3f(u.uLight, light.x * dpr, light.y * dpr, light.s)
    gl!.uniform1f(u.uRadius, Math.min(200, Math.max(90, (W / dpr) * 0.2)) * dpr)
    gl!.uniform3f(u.uMark, options.mark[0] * img.w, options.mark[1] * img.h, options.mark[2] * img.w)
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    for (const fn of frameListeners) fn()
  }

  function frame(now: number) {
    raf = 0
    if (destroyed) return
    const dt = last ? Math.min(50, now - last) : 16.7
    // A device that can't keep up gets fewer pixels, once, rather than a stutter
    if (last && now - last < 100) {
      slow.push(now - last)
      if (slow.length > 20) slow.shift()
      if (slow.length === 20 && maxDpr > 1 && slow.reduce((a, b) => a + b) / 20 > SLOW_MS) {
        maxDpr = 1
        slow.length = 0
        resize()
      }
    }
    last = now
    while (trail.length && now - trail[0].t > TRAIL_MS) trail.shift()
    const ease = 1 - Math.exp(-dt / EASE_MS) // by time, not by frame, so a 120Hz screen moves no faster
    light.s += (light.target - light.s) * ease
    if (Math.abs(light.target - light.s) < 0.003) light.s = light.target
    lean.x += (lean.tx - lean.x) * ease
    lean.y += (lean.ty - lean.y) * ease
    if (Math.abs(lean.tx - lean.x) < 0.001) lean.x = lean.tx
    if (Math.abs(lean.ty - lean.y) < 0.001) lean.y = lean.ty
    draw(now)
    const moving = trail.length > 0 || light.s !== light.target || lean.x !== lean.tx || lean.y !== lean.ty
    if (moving && visible) raf = requestAnimationFrame(frame)
    else last = 0
  }
  const kick = () => {
    if (!raf && visible && !destroyed) raf = requestAnimationFrame(frame)
  }

  function resize() {
    dpr = maxDpr
    const rect = canvas.getBoundingClientRect()
    W = Math.max(1, Math.round(rect.width * dpr))
    H = Math.max(1, Math.round(rect.height * dpr))
    canvas.width = W
    canvas.height = H
    gl!.viewport(0, 0, W, H)
    draw(performance.now())
  }

  function move(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const prev = trail[trail.length - 1]
    if (!prev || Math.hypot(prev.x - x, prev.y - y) > 5) {
      trail.push({ x, y, t: performance.now() })
      if (trail.length > TRAIL) trail.shift()
    }
    light.x = x
    light.y = y
    light.target = 1
    lean.tx = x / rect.width - 0.5
    lean.ty = y / rect.height - 0.5
    kick()
  }
  function leave(event: PointerEvent) {
    if (event.type === "pointerup" && event.pointerType === "mouse") return
    light.target = 0
    lean.tx = 0
    lean.ty = 0
    kick()
  }
  pointerTarget.addEventListener("pointermove", move)
  pointerTarget.addEventListener("pointerdown", move)
  pointerTarget.addEventListener("pointerleave", leave)
  pointerTarget.addEventListener("pointerup", leave)
  pointerTarget.addEventListener("pointercancel", leave)

  // A lost context hands the hero back to the static image
  const lost = (event: Event) => {
    event.preventDefault()
    options.onLost?.()
  }
  canvas.addEventListener("webglcontextlost", lost)

  // The depth map comes after the canvas, about 10 KB. Until it does, the painting stays flat.
  if (options.depth) {
    const map = new Image()
    map.decoding = "async"
    map.onload = () => {
      if (destroyed) return
      gl.activeTexture(gl.TEXTURE1)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map)
      gl.activeTexture(gl.TEXTURE0)
      // A small copy for the pins, so they move with the figure they sit on
      const small = document.createElement("canvas")
      small.width = 150
      small.height = 50
      const context = small.getContext("2d", { willReadFrequently: true })
      if (context) {
        context.drawImage(map, 0, 0, small.width, small.height)
        depth = { data: context.getImageData(0, 0, small.width, small.height).data, w: small.width, h: small.height }
      }
      draw(performance.now())
    }
    map.src = options.depth
  }

  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) kick()
  })
  intersection.observe(canvas)
  resize()

  return {
    project(fx, fy) {
      let x = fx
      let y = fy
      if (depth && light.s > 0) {
        const px = Math.min(depth.w - 1, Math.max(0, Math.round(fx * depth.w)))
        const py = Math.min(depth.h - 1, Math.max(0, Math.round(fy * depth.h)))
        const d = depth.data[(py * depth.w + px) * 4] / 255 - FOCUS
        x += lean.x * TILT[0] * light.s * d
        y += lean.y * TILT[1] * light.s * d
      }
      return coverPoint({ w: W / dpr, h: H / dpr }, img, options.position, x, y, zoom())
    },
    onFrame(fn) {
      frameListeners.add(fn)
    },
    setTones(next, nextSpark) {
      tones = next.flatMap(rgb)
      spark = rgb(nextSpark)
      draw(performance.now())
    },
    destroy() {
      destroyed = true
      cancelAnimationFrame(raf)
      resizeObserver.disconnect()
      intersection.disconnect()
      pointerTarget.removeEventListener("pointermove", move)
      pointerTarget.removeEventListener("pointerdown", move)
      pointerTarget.removeEventListener("pointerleave", leave)
      pointerTarget.removeEventListener("pointerup", leave)
      pointerTarget.removeEventListener("pointercancel", leave)
      canvas.removeEventListener("webglcontextlost", lost)
      frameListeners.clear()
      gl!.getExtension("WEBGL_lose_context")?.loseContext()
    },
  }
}
