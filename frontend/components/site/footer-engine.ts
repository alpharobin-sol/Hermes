// The footer's halftone, drawn once per size in WebGL so the dots stay sharp at any width and pixel density. The sky
// is a dot screen whose gold dots grow toward the bottom edge, from Night to a dawn glow. HERMES stands on the
// horizon in Night ink, cut from the dots, and the temple stands in front of it: the same screen, finer, its tone read
// from a duotone image (Night to gold) that the page also shows when WebGL is missing. Nothing animates: it draws when
// the image arrives and again when the footer changes size.

const VS = `attribute vec2 p;
void main() { gl_Position = vec4(p, 0., 1.); }`

const FS = `precision highp float;
uniform vec2 uRes;      // device px
uniform float uDpr;
uniform float uPitch;   // the sky's dot pitch, css px
uniform float uTPitch;  // the temple's, css px
uniform vec4 uRect;     // the temple in device px: x, y from the top, w, h
uniform float uGlow;    // css px from the bottom edge where the dots start to grow
uniform sampler2D uTex;
uniform sampler2D uWord;
uniform vec4 uWordRect; // the word in device px, off the canvas for none
uniform vec3 uInk, uGold, uVellum;
float sm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// A round dot screen: small gold dots at low cover, a checkerboard at half, small dark dots near full
float screen(vec2 c, float pitch, float cover) {
  vec2 q = c / pitch;
  float f = .5 + .25 * (cos(6.2831853 * q.x) + cos(6.2831853 * q.y));
  float aa = 1.2 / (pitch * uDpr);
  // Shifted by the edge's width so no cover draws no dots at all, and full cover leaves no specks
  return sm(-aa, aa, f - 1. + cover + aa * (2. * cover - 1.));
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 c = px / uDpr;
  float t = 1. - clamp((uRes.y - px.y) / uDpr / uGlow, 0., 1.);
  float cover = pow(sm(0., 1.04, t), 1.9);  // none behind the links, nearly full at the bottom edge
  vec3 col = mix(uInk, mix(uGold, uVellum, sm(.6, 1., t)), screen(c, uPitch, cover));
  vec2 wv = (px - uWordRect.xy) / uWordRect.zw;
  if (wv.x >= 0. && wv.x <= 1. && wv.y >= 0. && wv.y <= 1.) col = mix(col, uInk, texture2D(uWord, wv).a);
  vec2 uv = (px - uRect.xy) / uRect.zw;
  if (uv.x >= 0. && uv.x <= 1. && uv.y >= 0. && uv.y <= 1.) {
    vec4 s = texture2D(uTex, uv);
    vec3 w = vec3(.299, .587, .114);
    float tone = clamp((dot(s.rgb, w) - dot(uInk, w)) / dot(uGold - uInk, w), 0., 1.);
    col = mix(col, mix(uInk, uGold, screen(c, uTPitch, tone)), s.a);
  }
  col *= 1. + .07 * (hash(px) - .5);
  gl_FragColor = vec4(col, 1.);
}`

type Rect = { x: number; y: number; w: number; h: number }

export interface FooterArtOptions {
  pitch: number
  templePitch: number
  glow: (height: number) => number
  // The word, drawn white on clear, and where it goes in css px from the canvas's corner (null to leave it out)
  word?: { image: HTMLCanvasElement; rect: (canvas: DOMRect, temple: DOMRect) => Rect | null }
  ink: string
  gold: string
  vellum: string
  onLost?: () => void
}

export interface FooterArt {
  draw: () => void
  destroy: () => void
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]

// Draws into the canvas, with the temple wherever the page laid out its image. Returns null without WebGL.
export function mountFooterArt(canvas: HTMLCanvasElement, image: HTMLImageElement, options: FooterArtOptions): FooterArt | null {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, premultipliedAlpha: false })
  if (!gl) return null

  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, source)
    gl.compileShader(s)
    return s
  }
  const program = gl.createProgram()!
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VS))
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FS))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const at = gl.getAttribLocation(program, "p")
  gl.enableVertexAttribArray(at)
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)

  const texture = (unit: number, source: TexImageSource) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  }
  texture(0, image)
  if (options.word) texture(1, options.word.image)

  const u = (name: string) => gl.getUniformLocation(program, name)
  gl.uniform1i(u("uTex"), 0)
  gl.uniform1i(u("uWord"), 1)
  gl.uniform1f(u("uPitch"), options.pitch)
  gl.uniform1f(u("uTPitch"), options.templePitch)
  gl.uniform3fv(u("uInk"), rgb(options.ink))
  gl.uniform3fv(u("uGold"), rgb(options.gold))
  gl.uniform3fv(u("uVellum"), rgb(options.vellum))

  const draw = () => {
    if (gl.isContextLost()) return
    const box = canvas.getBoundingClientRect()
    if (box.width < 1 || box.height < 1) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.round(box.width * dpr)
    const h = Math.round(box.height * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const scale = w / box.width
    const temple = image.getBoundingClientRect()
    gl.viewport(0, 0, w, h)
    gl.uniform2f(u("uRes"), w, h)
    gl.uniform1f(u("uDpr"), scale)
    gl.uniform1f(u("uGlow"), options.glow(box.height))
    gl.uniform4f(
      u("uRect"),
      (temple.left - box.left) * scale,
      (temple.top - box.top) * scale,
      temple.width * scale,
      temple.height * scale
    )
    const word = options.word?.rect(box, temple)
    if (word) gl.uniform4f(u("uWordRect"), word.x * scale, word.y * scale, word.w * scale, word.h * scale)
    else gl.uniform4f(u("uWordRect"), -10, -10, 1, 1)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const lost = (e: Event) => {
    e.preventDefault()
    options.onLost?.()
  }
  canvas.addEventListener("webglcontextlost", lost)
  draw()

  return {
    draw,
    destroy: () => {
      canvas.removeEventListener("webglcontextlost", lost)
      gl.getExtension("WEBGL_lose_context")?.loseContext()
    },
  }
}
