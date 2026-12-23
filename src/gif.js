import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { STRIP_WIDTH, loadImage, prepareFrame } from './strip.js'

// How each countdown is recorded: the last two seconds, at eight small frames a second.
export const CLIP_WIDTH = 400
export const CLIP_HEIGHT = 300
export const CLIP_INTERVAL = 125
export const CLIP_LENGTH = 2000

const GIF_WIDTH = 400
// Hold the finished photo for a beat before the next clip starts.
const POSE_DELAY = 800
const TRANSPARENT = 255
// Pixels this close to what is already on screen are left alone, so camera noise doesn't bloat the file.
const TOLERANCE = 7

function nextTask() {
  return new Promise(function (resolve) { window.setTimeout(resolve, 0) })
}

function readPixels(canvas) {
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
}

// Clip frames play back at the pace they were recorded, then rest on the photo itself.
function buildTimeline(photos, stills) {
  return photos.flatMap(function (photo, index) {
    const clip = photo.clip || []
    return clip.map(function (item, position) {
      const next = clip[position + 1]
      const gap = next ? next.at - item.at : CLIP_INTERVAL
      return { image: item.canvas, delay: Math.min(400, Math.max(50, gap)) }
    }).concat({ image: stills[index], delay: POSE_DELAY })
  })
}

// One palette for the whole loop keeps the frame artwork from shifting color between moments.
function buildPalette(draw, photos, stills) {
  const samples = photos.flatMap(function (photo, index) {
    return photo.clip && photo.clip.length ? [photo.clip[0].canvas, stills[index]] : [stills[index]]
  }).map(function (image) { return readPixels(draw([image])) })
  const pixels = new Uint8ClampedArray(samples.length * samples[0].length)
  samples.forEach(function (data, index) { pixels.set(data, index * data.length) })
  return quantize(pixels, TRANSPARENT)
}

// Resolves to null if `isCancelled` turns true, so outdated work stops early.
export async function makeGif({ photos, frame, caption, isCancelled }) {
  const [draw, stills] = await Promise.all([
    prepareFrame({ frame, caption, single: true, scale: GIF_WIDTH / STRIP_WIDTH }),
    Promise.all(photos.map(function (photo) { return loadImage(photo.src) }))
  ])
  if (isCancelled()) return null

  const poster = draw([stills[0]])
  const { width, height } = poster
  const palette = buildPalette(draw, photos, stills)
  // The transparent slot must exist in the color table even when the photos need fewer colors.
  while (palette.length <= TRANSPARENT) palette.push([0, 0, 0])
  const colors = palette.slice(0, TRANSPARENT)

  const gif = GIFEncoder()
  const shown = new Uint8Array(width * height)
  const timeline = buildTimeline(photos, stills)
  for (let step = 0; step < timeline.length; step++) {
    await nextTask()
    if (isCancelled()) return null
    const data = readPixels(draw([timeline[step].image]))
    const indexed = applyPalette(data, colors)
    if (step === 0) {
      shown.set(indexed)
    } else {
      for (let i = 0; i < indexed.length; i++) {
        const current = colors[shown[i]]
        const same = indexed[i] === shown[i] || (
          Math.abs(current[0] - data[i * 4]) <= TOLERANCE &&
          Math.abs(current[1] - data[i * 4 + 1]) <= TOLERANCE &&
          Math.abs(current[2] - data[i * 4 + 2]) <= TOLERANCE)
        if (same) indexed[i] = TRANSPARENT
        else shown[i] = indexed[i]
      }
    }
    gif.writeFrame(indexed, width, height, {
      palette: step === 0 ? palette : undefined,
      delay: timeline[step].delay,
      transparent: step > 0,
      transparentIndex: TRANSPARENT,
      dispose: 1
    })
  }
  gif.finish()
  return { blob: new Blob([gif.bytes()], { type: 'image/gif' }), poster: poster.toDataURL('image/jpeg', 0.9), width, height }
}
