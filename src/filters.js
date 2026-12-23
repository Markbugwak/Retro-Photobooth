// Each filter is a color matrix plus an offset (0-255), with optional vignette and grain.
// The live camera view and the saved photo both read this table, so they always match.
const LUMA = [0.299, 0.587, 0.114]

// Matrix that keeps `amount` of the original color (0 = gray, 1 = unchanged), scaled per channel.
function tone(amount, red, green, blue) {
  return [red, green, blue].flatMap(function (gain, row) {
    return LUMA.map(function (weight, column) { return gain * (weight * (1 - amount) + (row === column ? amount : 0)) })
  })
}

export const FILTERS = [
  { id: 'original', name: 'Original', matrix: tone(1, 1, 1, 1), offset: [0, 0, 0] },
  { id: 'vintage', name: 'Vintage', matrix: [0.44156, 0.70748, 0.17388, 0.32108, 0.71112, 0.15456, 0.25024, 0.49128, 0.20052], offset: [0, 0, 0] },
  { id: 'mono', name: 'B&W', matrix: tone(0, 1.06, 1.06, 1.06), offset: [0, 0, 0] },
  { id: 'golden', name: 'Golden hour', matrix: tone(1, 1.08, 1.015, 0.88), offset: [10, 3, -2] },
  { id: 'blue', name: 'Blue hour', matrix: tone(1, 0.88, 1.01, 1.12), offset: [-2, 2, 9] },
  { id: 'faded', name: 'Faded film', matrix: tone(0.7, 0.76, 0.75, 0.7), offset: [46, 41, 43] },
  { id: 'rose', name: 'Rose', matrix: tone(0.85, 1.04, 0.9, 0.95), offset: [16, 5, 14] },
  { id: 'mint', name: 'Cool mint', matrix: tone(0.8, 0.85, 1, 0.95), offset: [4, 14, 13] },
  { id: 'noir', name: 'Noir', matrix: tone(0, 1.5, 1.5, 1.5), offset: [-54, -54, -54], vignette: 0.45 },
  { id: 'disposable', name: 'Disposable', matrix: tone(1.18, 1.16, 1.1, 1.02), offset: [-6, -10, -18], vignette: 0.5, grain: 30 }
]

export function getFilter(id) {
  return FILTERS.find(function (item) { return item.id === id }) || FILTERS[0]
}

// Filters a canvas in place. Clips skip grain because moving noise makes GIFs huge.
export function filterCanvas(canvas, id, { grain = true } = {}) {
  if (id === 'original') return canvas
  const { matrix: m, offset: o, vignette = 0, grain: grainAmount = 0 } = getFilter(id)
  const noise = grain ? grainAmount : 0
  const { width, height } = canvas
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const pixels = ctx.getImageData(0, 0, width, height)
  const data = pixels.data // Uint8ClampedArray, so values clamp to 0-255 on write.
  for (let y = 0, i = 0; y < height; y++) {
    const dy = (y + 0.5) / height * 2 - 1
    for (let x = 0; x < width; x++, i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2]
      let shade = 1
      if (vignette) {
        const dx = (x + 0.5) / width * 2 - 1
        const edge = Math.max(0, Math.min(1, (Math.sqrt((dx * dx + dy * dy) / 2) - 0.45) / 0.55))
        shade = 1 - vignette * edge * edge * (3 - 2 * edge)
      }
      const speck = noise ? (Math.random() - 0.5) * noise : 0
      data[i] = Math.max(0, m[0] * r + m[1] * g + m[2] * b + o[0]) * shade + speck
      data[i + 1] = Math.max(0, m[3] * r + m[4] * g + m[5] * b + o[1]) * shade + speck
      data[i + 2] = Math.max(0, m[6] * r + m[7] * g + m[8] * b + o[2]) * shade + speck
    }
  }
  ctx.putImageData(pixels, 0, 0)
  return canvas
}
