const vertex = `#version 300 es
uniform float phase;
out vec2 uv;
out vec4 centers;
void main() {
  // One oversized triangle. Calculate the moving field centers per vertex.
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  uv = vec2(p.x, 1.0 - p.y);
  centers = vec4(0.27, 0.12, 0.12, 0.88) +
            vec4(0.19, 0.12, 0.16, 0.17) * sin(phase * vec4(1.0, 1.3, 0.8, 1.2) + vec4(0, 3, 2, 1));
}`
export const meshField = `#version 300 es
precision highp float;
in vec2 uv;
in vec4 centers;
uniform vec3 colors[4];
out vec4 result;
vec3 meshColor(vec2 point) {
  vec2 a = (point - centers.xy) * vec2(1.2, 0.88);
  vec2 b = (point - centers.zw) * vec2(1.1, 0.84);
  float t = smoothstep(0.5, 1.24, point.x + (point.y - 0.5) * 0.38 + centers.x * 0.28);
  vec3 base = mix(colors[2], colors[3], t);
  vec3 wash = mix(colors[1], base, smoothstep(0.0, 0.64, dot(a, a)));
  return mix(colors[0], wash, smoothstep(0.0, 0.75, dot(b, b)));
}`

export function createProgram(gl: WebGL2RenderingContext, fragment: string) {
  const program = gl.createProgram()
  if (!program) return
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) {
      gl.deleteProgram(program)
      return
    }
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  const parallel = gl.getExtension('KHR_parallel_shader_compile')
  let phase: WebGLUniformLocation | null
  let colors: WebGLUniformLocation | null
  let lastPalette = ''
  const stops = new Float32Array(12)
  return {
    program,
    prepare() {
      if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return 'pending'
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return 'failed'
      gl.useProgram(program)
      phase = gl.getUniformLocation(program, 'phase')
      colors = gl.getUniformLocation(program, 'colors[0]')
      return 'ready'
    },
    setMesh(palette: string, seconds: number) {
      if (palette !== lastPalette) {
        for (let i = 0; i < 4; i++) {
          const c = parseInt(palette.slice(i * 7 + 1, i * 7 + 7), 16)
          stops[i * 3] = (c >> 16) / 255
          stops[i * 3 + 1] = ((c >> 8) & 255) / 255
          stops[i * 3 + 2] = (c & 255) / 255
        }
        gl.uniform3fv(colors, stops)
        lastPalette = palette
      }
      gl.uniform1f(phase, seconds * 0.65)
    },
    dispose: () => gl.deleteProgram(program),
  }
}

// The mesh host draws just one live field. A lens over that field reuses
// its exact phase and palette without reading back a framebuffer.
export const meshFrames: {
  source?: HTMLElement
  seconds: number
  changed?: (source: HTMLElement) => void
} = { seconds: 0 }

export function bound(value: number | undefined, fallback: number, max: number) {
  return value && Number.isFinite(value) ? Math.min(max, Math.max(1, Math.floor(value))) : fallback
}
