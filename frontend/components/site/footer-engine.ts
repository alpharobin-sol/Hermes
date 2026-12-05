// The footer's halftone, drawn once per size in WebGL so the dots stay sharp at any width and pixel density. One dot
// screen runs through the whole print: Night under the links, then gold dots that grow toward the bottom edge into a
// vellum glow. The temple is printed in the same screen, its tone read from a duotone image (Night to gold) that the
// page also shows when WebGL is missing, and lifted toward the light as it nears the ground, so its stairs dissolve
// into the glow instead of ending on an edge. Nothing animates: it draws when the image arrives and again when the
// footer changes size.

const VS = `attribute vec2 p;
void main() { gl_Position = vec4(p, 0., 1.); }`

const FS = `precision highp float;
uniform vec2 uRes;      // device px
uniform float uDpr;
uniform float uPitch;   // the dot pitch, css px
uniform vec4 uRect;     // the temple in device px: x, y from the top, w, h
uniform float uGlow;    // css px from the bottom edge where the dots start to grow
uniform sampler2D uTex;
uniform vec3 uInk, uGold, uVellum;
float sm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// A round dot screen: small light dots at low cover, a checkerboard at half, small dark dots near full
float screen(vec2 c, float cover) {
  vec2 q = c / uPitch;
  float f = .5 + .25 * (cos(6.2831853 * q.x) + cos(6.2831853 * q.y));
  float aa = 1.2 / (uPitch * uDpr);
  // Shifted by the edge's width so no cover draws no dots at all, and full cover leaves no specks
  return sm(-aa, aa, f - 1. + cover + aa * (2. * cover - 1.));
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 c = px / uDpr;
  float t = 1. - clamp((uRes.y - px.y) / uDpr / uGlow, 0., 1.);
  float cover = pow(sm(-.06, .72, t), 1.15);  // the finest dots at the band's top, full near the bottom edge
  vec3 paper = mix(uGold, uVellum, sm(.55, 1., t));
  vec3 col = mix(uInk, paper, screen(c, cover));
  vec2 uv = (px - uRect.xy) / uRect.zw;
  if (uv.x >= 0. && uv.x <= 1. && uv.y >= 0. && uv.y <= 1.) {
    vec4 s = texture2D(uTex, uv);
    vec3 w = vec3(.299, .587, .114);
    float tone = clamp((dot(s.rgb, w) - dot(uInk, w)) / dot(uGold - uInk, w), 0., 1.);
    // Lifted toward the light it stands in: a little everywhere, wholly at the foot of the stairs
    tone = mix(tone, 1., .15 + .85 * sm(.45, .9, uv.y));
    // Printed in the same screen as the sky, with some of the photo's own tone kept under the dots
    vec3 temple = mix(mix(uInk, paper, screen(c, tone)), mix(uInk, paper, tone), .45);
    col = mix(col, temple, sm(.25, .85, s.a));
  }
  col *= 1. + .06 * (hash(px) - .5);
  gl_FragColor = vec4(col, 1.);
}`

export interface FooterArtOptions {
  pitch: number
  glow: (height: number) => number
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

  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)

  const u = (name: string) => gl.getUniformLocation(program, name)
  gl.uniform1i(u("uTex"), 0)
  gl.uniform1f(u("uPitch"), options.pitch)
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
