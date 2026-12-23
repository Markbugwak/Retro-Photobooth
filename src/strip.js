import christmasTop from './frames/christmas-top.svg'
import christmasBottom from './frames/christmas-bottom.svg'
import christmasSide from './frames/christmas-side.svg'
import newYearTop from './frames/new-year-top.svg'
import newYearBottom from './frames/new-year-bottom.svg'
import newYearSide from './frames/new-year-side.svg'

export const STRIP_WIDTH = 720

const SERIF = '"Playfair Display", Georgia, serif'
const MONO = '"DM Mono", monospace'

// From July on, people are celebrating the year ahead; before that, the one that just began.
function celebratedYear(now) {
  return now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear()
}

// Every measurement is in strip units (720 wide), shared by the on-page preview and the saved image.
export const HOLIDAY_FRAMES = {
  christmas: {
    background: '#7d2328',
    side: christmasSide,
    top: { src: christmasTop, height: 200 },
    bottom: { src: christmasBottom, height: 200, overlap: 40 },
    lettering: [{ text: 'Merry Christmas', y: 164, style: 'italic', weight: 600, size: 60, color: '#fbeed6' }],
    caption: { y: 180, size: 22, color: '#4a1c1d' }
  },
  newyear: {
    background: '#171e3b',
    side: newYearSide,
    top: { src: newYearTop, height: 230 },
    bottom: { src: newYearBottom, height: 200, overlap: 40 },
    lettering: [
      { text: 'Happy New Year', y: 98, style: 'italic', weight: 500, size: 40, color: '#fbf0d6' },
      { text: String(celebratedYear(new Date())), y: 188, style: 'normal', weight: 600, size: 96, color: '#f0c869' }
    ],
    caption: { y: 181, size: 22, color: '#fbf0d6' }
  }
}
export const HOLIDAY_FONTS = { serif: SERIF, mono: MONO }

const HOLIDAY_PAD = 40
const HOLIDAY_GAP = 14
const HOLIDAY_MAT = 5
const SIDE_TILE = 240

const BACKGROUNDS = { film: '#25231e', polaroid: '#f5f0e5', kraft: '#c3a57e', grid: '#f5f0e5', none: '#25231e' }

export function loadImage(src) {
  return new Promise(function (resolve, reject) {
    const image = new Image()
    image.onload = function () { resolve(image) }
    image.onerror = function () { reject(new Error('An image could not be loaded.')) }
    image.src = src
  })
}

// Canvas text silently falls back unless the web font is already loaded. Never let a slow font block a save.
function loadFonts(fonts) {
  if (!document.fonts || !document.fonts.load) return Promise.resolve()
  const loading = Promise.all(fonts.map(function (font) { return document.fonts.load(font) })).catch(function () {})
  return Promise.race([loading, new Promise(function (resolve) { window.setTimeout(resolve, 1500) })])
}

function fitCover(ctx, image, x, y, width, height) {
  const scale = Math.max(width / image.width, height / image.height)
  const sourceWidth = width / scale
  const sourceHeight = height / scale
  ctx.drawImage(image, (image.width - sourceWidth) / 2, (image.height - sourceHeight) / 2, sourceWidth, sourceHeight, x, y, width, height)
}

// Layout is always in 720-wide strip units; `scale` only changes the output size.
function createCanvas(width, height, scale) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: scale < 1 })
  ctx.scale(scale, scale)
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

// Drawing an SVG repaints all of its paths, so flatten it once before reusing it for many GIF frames.
async function loadArt(src, height, scale) {
  const image = await loadImage(src)
  const ctx = createCanvas(STRIP_WIDTH, height, scale)
  ctx.drawImage(image, 0, 0, STRIP_WIDTH, height)
  return ctx.canvas
}

async function prepareHoliday(holiday, caption, scale) {
  const [side, top, bottom] = await Promise.all([
    loadArt(holiday.side, SIDE_TILE, scale),
    loadArt(holiday.top.src, holiday.top.height, scale),
    loadArt(holiday.bottom.src, holiday.bottom.height, scale),
    loadFonts(holiday.lettering.map(function (line) { return line.style + ' ' + line.weight + ' ' + line.size + 'px ' + SERIF }).concat('500 22px ' + MONO))
  ])
  return function (images) {
    const photoWidth = STRIP_WIDTH - HOLIDAY_PAD * 2
    const photoHeight = photoWidth * 3 / 4
    const photosHeight = images.length * photoHeight + (images.length - 1) * HOLIDAY_GAP
    const bottomY = holiday.top.height + photosHeight - holiday.bottom.overlap
    const height = bottomY + holiday.bottom.height
    const ctx = createCanvas(STRIP_WIDTH, height, scale)

    ctx.fillStyle = holiday.background
    ctx.fillRect(0, 0, STRIP_WIDTH, height)
    for (let y = 0; y < height; y += SIDE_TILE) ctx.drawImage(side, 0, y, STRIP_WIDTH, SIDE_TILE)
    ctx.drawImage(top, 0, 0, STRIP_WIDTH, holiday.top.height)

    images.forEach(function (image, index) {
      const y = holiday.top.height + index * (photoHeight + HOLIDAY_GAP)
      ctx.fillStyle = '#fbeed6'
      ctx.fillRect(HOLIDAY_PAD - HOLIDAY_MAT, y - HOLIDAY_MAT, photoWidth + HOLIDAY_MAT * 2, photoHeight + HOLIDAY_MAT * 2)
      ctx.drawImage(image, HOLIDAY_PAD, y, photoWidth, photoHeight)
    })
    ctx.drawImage(bottom, 0, bottomY, STRIP_WIDTH, holiday.bottom.height)

    ctx.textAlign = 'center'
    holiday.lettering.forEach(function (line) {
      ctx.fillStyle = line.color
      ctx.font = line.style + ' ' + line.weight + ' ' + line.size + 'px ' + SERIF
      ctx.fillText(line.text, STRIP_WIDTH / 2, line.y)
    })
    if (caption) {
      ctx.fillStyle = holiday.caption.color
      ctx.font = '500 ' + holiday.caption.size + 'px ' + MONO
      ctx.fillText(caption, STRIP_WIDTH / 2, bottomY + holiday.caption.y, STRIP_WIDTH - 30)
    }
    return ctx.canvas
  }
}

function renderClassic(images, frame, caption, asGrid, scale) {
  const width = STRIP_WIDTH
  const pad = frame === 'polaroid' ? 28 : frame === 'none' ? 0 : 34
  const gap = asGrid ? 14 : 12
  const photoWidth = asGrid ? (width - pad * 2 - gap) / 2 : width - pad * 2
  const photoHeight = asGrid ? photoWidth : Math.round(photoWidth * 3 / 4)
  const captionHeight = caption ? (asGrid ? 76 : 74) : (asGrid ? 28 : 20)
  const height = asGrid
    ? pad * 2 + photoHeight * 2 + gap + captionHeight
    : pad * 2 + images.length * photoHeight + (images.length - 1) * gap + captionHeight
  const ctx = createCanvas(width, height, scale)
  ctx.fillStyle = BACKGROUNDS[frame]
  ctx.fillRect(0, 0, width, height)

  images.forEach(function (image, index) {
    if (asGrid) {
      const x = pad + (index % 2) * (photoWidth + gap)
      const y = pad + Math.floor(index / 2) * (photoHeight + gap)
      fitCover(ctx, image, x, y, photoWidth, photoHeight)
      return
    }
    const y = pad + index * (photoHeight + gap)
    ctx.drawImage(image, pad, y, photoWidth, photoHeight)
    if (frame === 'film') {
      ctx.fillStyle = '#e8dfc9'
      const hole = 6, step = 32
      for (let dot = 0; dot < Math.ceil(photoHeight / step); dot++) {
        const cy = y + 12 + dot * step
        ctx.fillRect(8, cy, hole, 12)
        ctx.fillRect(width - 14, cy, hole, 12)
      }
    }
  })

  ctx.textAlign = 'center'
  if (caption) {
    ctx.fillStyle = frame === 'film' || frame === 'none' ? '#e8dfc9' : '#37312a'
    ctx.font = '500 18px monospace'
    ctx.fillText(caption, width / 2, height - (frame === 'film' ? 30 : 26), width - 30)
  }
  if (frame === 'film') {
    ctx.fillStyle = '#e8dfc9'
    ctx.font = '10px monospace'
    ctx.fillText('AFTERGLOW  •  400 ISO  •  ' + new Date().toLocaleDateString(), width / 2, height - 8, width - 30)
  }
  return ctx.canvas
}

// Loads everything a frame needs, then returns a function that draws images into it.
// `single` keeps one photo at full width, for GIF frames.
export async function prepareFrame({ frame, caption, single = false, scale = 1 }) {
  const text = caption.trim().slice(0, 48)
  const holiday = HOLIDAY_FRAMES[frame]
  if (holiday) return prepareHoliday(holiday, text, scale)
  return function (images) { return renderClassic(images, frame, text, frame === 'grid' && !single, scale) }
}

export async function renderStrip({ photos, frame, caption }) {
  const [draw, images] = await Promise.all([
    prepareFrame({ frame, caption }),
    Promise.all(photos.map(function (photo) { return loadImage(photo.src) }))
  ])
  return draw(images)
}

export function canvasToBlob(canvas, type, quality) {
  return new Promise(function (resolve, reject) {
    canvas.toBlob(function (blob) {
      if (blob) resolve(blob)
      else reject(new Error('The image could not be saved.'))
    }, type, quality)
  })
}
