// The hero's fresco, printed live as an ordered dither in WebGL2. The static image paints first. Once the canvas is
// ready, one print pass runs from Phosphorus' torch to Apollo and turns the painting into a four-tone dither. After
// that the pointer is a light: under it the painting's own colour comes back, and where it moves the dither breaks into
// grain that settles again. Nothing runs while nothing moves: no idle loop, no frames offscreen.

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uImg;
uniform vec2 uRes;
uniform vec2 uImgSize;
uniform vec2 uPos;
uniform float uZoom;
uniform vec2 uShift;
uniform float uDpr;
uniform float uCell;
uniform float uTime;
uniform float uPrint;
uniform vec3 uTone[4];
uniform vec3 uSpark;
uniform vec4 uTrail[24];
uniform int uTrailN;
uniform vec3 uLight;
uniform vec3 uMark;
uniform vec2 uLevels;
uniform float uDetail;
out vec4 o;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float bayer2(vec2 a) { a = floor(a); return fract(a.x * .5 + a.y * a.y * .75); }
float bayer4(vec2 a) { return bayer2(.5 * a) * .25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(.5 * a) * .25 + bayer2(a); }

// Canvas px to image px, the way object-fit: cover and object-position place the static image
vec2 toImage(vec2 q) {
  float s = max(uRes.x / uImgSize.x, uRes.y / uImgSize.y) * uZoom;
  vec2 off = (uRes - uImgSize * s) * uPos + uShift;
  return (q - off) / s;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  // Cells sit on the painting, not the screen, so the pattern rides the parallax instead of crawling over it
  float s = max(uRes.x / uImgSize.x, uRes.y / uImgSize.y) * uZoom;
  vec2 ip = toImage(p);
  float ci = uCell * uDpr / s;
  vec2 cell = floor(ip / ci);
  vec2 cImage = (cell + .5) * ci;
  vec2 c = p + (cImage - ip) * s;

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

  // The print pass, right to left; its front fizzes
  float x = c.x / uRes.x;
  float front = 1.15 - uPrint * 1.45;
  float printed = smoothstep(front, front + .12, x);
  float edge = 1. - abs(printed * 2. - 1.);
  float fizz = max(w, edge);

  vec2 uv = (cImage + jit * fizz * 26. * uDpr / s) / uImgSize;
  float l = dot(texture(uImg, uv).rgb, vec3(.299, .587, .114));
  float lb = dot(textureLod(uImg, uv, 4.).rgb, vec3(.299, .587, .114));
  l = smoothstep(uLevels.x, uLevels.y, l + (l - lb) * uDetail);

  vec2 dl = c - uLight.xy;
  float r = 190. * uDpr;
  float pool = uLight.z * exp(-dot(dl, dl) / (r * r));
  l += pool * .18;

  float thr = mix(bayer8(cell) + .5 / 64., n, fizz);
  float t = clamp(l, 0., .999) * 3.;
  float i = floor(t);
  float k = i + step(thr, t - i);
  vec3 dither = k < .5 ? uTone[0] : k < 1.5 ? uTone[1] : k < 2.5 ? uTone[2] : uTone[3];
  float spark = step(1. - .16 * fizz, hash(cell * 1.91 + tick * 2.3)) * step(.05, fizz);
  dither = mix(dither, uSpark, spark);

  vec3 paint = texture(uImg, ip / uImgSize).rgb;
  vec3 col = mix(dither, paint, clamp(pool * 1.25 - w * .5, 0., 1.));
  col = mix(paint, col, printed);

  // The Hermes mark over Apollo stays as it is
  float mark = 1. - smoothstep(uMark.z - 1.5, uMark.z, distance(ip, uMark.xy));
  o = vec4(mix(col, paint, mark), 1.);
}`

export type Tones = [string, string, string, string]

export interface FrescoOptions {
  position: [number, number] // object-position, as fractions
  mark: [number, number, number] // the mark's centre and radius, as fractions of the image's width and height
  tones: Tones
  spark: string
  cell?: number // dither cell, CSS px
  print?: boolean // run the print pass (off when the hero is out of view at mount)
  onLost?: () => void
}

export interface Fresco {
  // Image fractions to CSS px inside the canvas, including the parallax, for pins that ride the fresco
  project(fx: number, fy: number): { x: number; y: number }
  onFrame(fn: () => void): void
  onPrinted(fn: () => void): void
  setTones(tones: Tones, spark: string): void
  destroy(): void
}

const TRAIL = 24
const TRAIL_MS = 900
const PRINT_MS = 1700
const PARALLAX = 0.012

function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16)
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}

// Where an image fraction lands in a box, as object-fit: cover places it, zoomed and shifted for the parallax
export function coverPoint(
  box: { w: number; h: number },
  image: { w: number; h: number },
  position: [number, number],
  fx: number,
  fy: number,
  zoom = 1,
  shift = { x: 0, y: 0 }
) {
  const s = Math.max(box.w / image.w, box.h / image.h) * zoom
  return {
    x: (box.w - image.w * s) * position[0] + shift.x + fx * image.w * s,
    y: (box.h - image.h * s) * position[1] + shift.y + fy * image.h * s,
  }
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

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  const names = ["uImg", "uRes", "uImgSize", "uPos", "uZoom", "uShift", "uDpr", "uCell", "uTime", "uPrint", "uTone", "uSpark", "uTrail", "uTrailN", "uLight", "uMark", "uLevels", "uDetail"] as const
  const u = Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)])) as Record<(typeof names)[number], WebGLUniformLocation | null>

  const img = { w: image.naturalWidth, h: image.naturalHeight }
  const cell = options.cell ?? 2
  let tones = options.tones.flatMap(rgb)
  let spark = rgb(options.spark)
  let dpr = 1
  let W = 1
  let H = 1
  const trail: { x: number; y: number; t: number }[] = []
  const trailData = new Float32Array(TRAIL * 4)
  const light = { x: 0, y: 0, s: 0, target: 0 }
  const shift = { x: 0, y: 0, tx: 0, ty: 0 }
  const t0 = performance.now()
  let printStart: number | null = null
  let printed = options.print === false ? 1 : 0
  let raf = 0
  let visible = true
  let destroyed = false
  const frameListeners = new Set<() => void>()
  const printedListeners = new Set<() => void>()

  const zoom = () => 1 + PARALLAX * 2 * light.s

  function draw(now: number) {
    gl!.uniform1i(u.uImg, 0)
    gl!.uniform2f(u.uRes, W, H)
    gl!.uniform2f(u.uImgSize, img.w, img.h)
    gl!.uniform2f(u.uPos, options.position[0], options.position[1])
    gl!.uniform1f(u.uZoom, zoom())
    gl!.uniform2f(u.uShift, shift.x * light.s, shift.y * light.s)
    gl!.uniform1f(u.uDpr, dpr)
    gl!.uniform1f(u.uCell, cell)
    gl!.uniform1f(u.uTime, (now - t0) / 1000)
    gl!.uniform1f(u.uPrint, printed)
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
    gl!.uniform3f(u.uMark, options.mark[0] * img.w, options.mark[1] * img.h, options.mark[2] * img.w)
    gl!.uniform2f(u.uLevels, 0, 0.8)
    gl!.uniform1f(u.uDetail, 0.6)
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    for (const fn of frameListeners) fn()
  }

  function frame(now: number) {
    raf = 0
    if (destroyed) return
    if (printed < 1) {
      printStart ??= now
      printed = Math.min(1, (now - printStart) / PRINT_MS)
      if (printed === 1) for (const fn of printedListeners) fn()
    }
    while (trail.length && now - trail[0].t > TRAIL_MS) trail.shift()
    light.s += (light.target - light.s) * 0.12
    if (Math.abs(light.target - light.s) < 0.003) light.s = light.target
    shift.x += (shift.tx - shift.x) * 0.08
    shift.y += (shift.ty - shift.y) * 0.08
    if (Math.abs(shift.tx - shift.x) < 0.05) shift.x = shift.tx
    if (Math.abs(shift.ty - shift.y) < 0.05) shift.y = shift.ty
    draw(now)
    const moving = printed < 1 || trail.length > 0 || light.s !== light.target || shift.x !== shift.tx || shift.y !== shift.ty
    if (moving && visible) raf = requestAnimationFrame(frame)
  }
  const kick = () => {
    if (!raf && visible && !destroyed) raf = requestAnimationFrame(frame)
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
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
    const last = trail[trail.length - 1]
    if (!last || Math.hypot(last.x - x, last.y - y) > 5) {
      trail.push({ x, y, t: performance.now() })
      if (trail.length > TRAIL) trail.shift()
    }
    light.x = x
    light.y = y
    light.target = 1
    const reach = PARALLAX * Math.max(rect.width, rect.height) * dpr
    shift.tx = (0.5 - x / rect.width) * reach
    shift.ty = (0.5 - y / rect.height) * reach * 0.6
    kick()
  }
  function leave(event: PointerEvent) {
    if (event.type === "pointerup" && event.pointerType === "mouse") return
    light.target = 0
    shift.tx = 0
    shift.ty = 0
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

  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) kick()
  })
  intersection.observe(canvas)
  resize()
  kick()

  const fresco: Fresco = {
    project(fx, fy) {
      const rect = { w: W / dpr, h: H / dpr }
      return coverPoint(rect, img, options.position, fx, fy, zoom(), {
        x: (shift.x * light.s) / dpr,
        y: (shift.y * light.s) / dpr,
      })
    },
    onFrame(fn) {
      frameListeners.add(fn)
    },
    onPrinted(fn) {
      if (printed === 1) fn()
      else printedListeners.add(fn)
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
      printedListeners.clear()
      gl!.getExtension("WEBGL_lose_context")?.loseContext()
    },
  }
  return fresco
}
