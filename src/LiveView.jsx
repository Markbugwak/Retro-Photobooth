import { useEffect, useRef } from 'react'
import { filterCanvas, getFilter } from './filters.js'

const VERTEX = `
attribute vec2 corner;
uniform vec4 crop;
varying vec2 point;
varying vec2 source;
void main() {
  point = vec2(corner.x, 1.0 - corner.y);
  source = crop.xy + point * crop.zw;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

// Mirrors filterCanvas() in filters.js.
const FRAGMENT = `
precision highp float;
uniform sampler2D video;
uniform mat3 matrix;
uniform vec3 offset;
uniform float vignette;
uniform float grain;
uniform float seed;
varying vec2 point;
varying vec2 source;
void main() {
  vec3 color = max(matrix * texture2D(video, source).rgb + offset, 0.0);
  float edge = smoothstep(0.45, 1.0, length(point * 2.0 - 1.0) / 1.41421);
  color *= 1.0 - vignette * edge;
  color += (fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * grain;
  gl_FragColor = vec4(color, 1.0);
}`

function createGpuPainter(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
  const corner = gl.getAttribLocation(program, 'corner')
  gl.enableVertexAttribArray(corner)
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE)
  for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR)
  const at = function (name) { return gl.getUniformLocation(program, name) }
  const uniforms = { crop: at('crop'), matrix: at('matrix'), offset: at('offset'), vignette: at('vignette'), grain: at('grain'), seed: at('seed') }

  return function (video, crop, id) {
    const { matrix: m, offset, vignette = 0, grain = 0 } = getFilter(id)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video)
    gl.uniform4f(uniforms.crop, crop.x / video.videoWidth, crop.y / video.videoHeight, crop.width / video.videoWidth, crop.height / video.videoHeight)
    // WebGL reads matrices column by column.
    gl.uniformMatrix3fv(uniforms.matrix, false, [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]])
    gl.uniform3f(uniforms.offset, offset[0] / 255, offset[1] / 255, offset[2] / 255)
    gl.uniform1f(uniforms.vignette, vignette)
    gl.uniform1f(uniforms.grain, grain / 255)
    gl.uniform1f(uniforms.seed, Math.random() * 100)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
}

// Slower path for browsers without WebGL.
function createBasicPainter(canvas) {
  canvas.width = 480
  canvas.height = 360
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  return function (video, crop, id) {
    ctx.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height)
    filterCanvas(canvas, id)
  }
}

// Paints the filtered camera on top of the video, using the same crop as the saved photo.
export default function LiveView({ videoRef, filter, mirrored, getCrop }) {
  const canvasRef = useRef(null)
  const filterRef = useRef(filter)
  filterRef.current = filter

  useEffect(function () {
    const canvas = canvasRef.current
    const paint = createGpuPainter(canvas) || createBasicPainter(canvas)
    let request = 0
    let lastTime = -1
    let lastFilter = ''
    const loop = function () {
      request = window.requestAnimationFrame(loop)
      const video = videoRef.current
      if (!video || video.readyState < 2 || !video.videoWidth) return
      if (video.currentTime === lastTime && filterRef.current === lastFilter) return
      lastTime = video.currentTime
      lastFilter = filterRef.current
      paint(video, getCrop(video), lastFilter)
      canvas.style.visibility = 'visible'
    }
    // If the graphics context is lost, reveal the plain video underneath instead of a frozen picture.
    const onLost = function () {
      window.cancelAnimationFrame(request)
      canvas.style.visibility = 'hidden'
    }
    canvas.addEventListener('webglcontextlost', onLost)
    loop()
    return function () {
      window.cancelAnimationFrame(request)
      canvas.removeEventListener('webglcontextlost', onLost)
    }
  }, [videoRef, getCrop])

  return <canvas ref={canvasRef} width="960" height="720" className={'live-filter ' + (mirrored ? 'mirror' : '')} style={{ visibility: 'hidden' }} aria-hidden="true" />
}
