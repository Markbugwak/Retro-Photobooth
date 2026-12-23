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

// Every measurement is in strip units (720 wide), whatever size the result is drawn at.
const HOLIDAY_FRAMES = {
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
const SIDE_TILE = 240
const PAPER_TILE = 360

export const FRAMES = [
  { id: 'film', name: 'Film' },
  { id: 'polaroid', name: 'Polaroid' },
  { id: 'kraft', name: 'Kraft paper' },
  { id: 'grid', name: '2×2 Grid' },
  { id: 'christmas', name: 'Christmas' },
  { id: 'christmas-grid', name: 'Christmas 2×2' },
  { id: 'newyear', name: 'New Year' },
  { id: 'newyear-grid', name: 'New Year 2×2' },
  { id: 'none', name: 'No frame' }
]

export function isGridFrame(frame) {
  return frame.endsWith('grid')
}

function loadImage(src) {
  return new Promise(function (resolve, reject) {
    const image = new Image()
    image.onload = function () { resolve(image) }
    image.onerror = function () { reject(new Error('An image could not be loaded.')) }
    image.src = src
  })
}

// Photos are redrawn on every caption keystroke, so decode each one only once.
const photoImages = new WeakMap()
export function loadPhoto(photo) {
  if (!photoImages.has(photo)) {
    const loading = loadImage(photo.src)
    loading.catch(function () { photoImages.delete(photo) })
    photoImages.set(photo, loading)
  }
  return photoImages.get(photo)
}

// Canvas text silently falls back unless the web font is already loaded. Never let a slow font block a save.
function loadFonts(fonts) {
  if (!document.fonts || !document.fonts.load) return Promise.resolve()
  const loading = Promise.all(fonts.map(function (font) { return document.fonts.load(font) })).catch(function () {})
  return Promise.race([loading, new Promise(function (resolve) { window.setTimeout(resolve, 1500) })])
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

// Fixed-seed randomness: the texture is identical in the preview, the download and every GIF frame.
function seededRandom(seed) {
  let state = seed
  return function () {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
}

const paperTiles = new Map()
function paperTile(kind, scale) {
  const key = kind + scale
  if (paperTiles.has(key)) return paperTiles.get(key)
  const random = seededRandom(kind === 'kraft' ? 77 : 41)
  const ctx = createCanvas(PAPER_TILE, PAPER_TILE, scale)
  const { width, height } = ctx.canvas
  const grain = ctx.createImageData(width, height)
  // Grain is per pixel, so small GIF frames need a lighter touch to look the same.
  const strength = (kind === 'kraft' ? 30 : 15) * Math.sqrt(scale)
  for (let i = 0; i < grain.data.length; i += 4) {
    const light = random() > 0.5 ? 255 : 0
    grain.data[i] = grain.data[i + 1] = grain.data[i + 2] = light
    grain.data[i + 3] = random() * strength
  }
  ctx.putImageData(grain, 0, 0)
  const fibers = kind === 'kraft' ? 190 : 34
  ctx.lineCap = 'round'
  for (let i = 0; i < fibers; i++) {
    // Keep fibers inside the tile so repeats have no cut edges.
    const x = 14 + random() * (PAPER_TILE - 28), y = 14 + random() * (PAPER_TILE - 28)
    const angle = random() * Math.PI * 2, length = 4 + random() * 9
    ctx.strokeStyle = random() > 0.45 ? 'rgba(84,56,26,' + (0.1 + random() * 0.24) + ')' : 'rgba(255,240,212,' + (0.12 + random() * 0.26) + ')'
    ctx.lineWidth = 0.7 + random() * 0.9
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x + Math.cos(angle + 0.7) * length / 2, y + Math.sin(angle + 0.7) * length / 2, x + Math.cos(angle) * length, y + Math.sin(angle) * length)
    ctx.stroke()
  }
  paperTiles.set(key, ctx.canvas)
  return ctx.canvas
}

function fillPaper(ctx, tile, color, width, height) {
  ctx.fillStyle = color
  ctx.fillRect(0, 0, width, height)
  for (let y = 0; y < height; y += PAPER_TILE) {
    for (let x = 0; x < width; x += PAPER_TILE) ctx.drawImage(tile, x, y, PAPER_TILE, PAPER_TILE)
  }
}

function drawCover(ctx, image, cell) {
  const scale = Math.max(cell.width / image.width, cell.height / image.height)
  const width = cell.width / scale
  const height = cell.height / scale
  ctx.drawImage(image, (image.width - width) / 2, (image.height - height) / 2, width, height, cell.x, cell.y, cell.width, cell.height)
}

// A soft shadow along the top and left edges makes a print look set into its card.
function drawInset(ctx, cell, depth) {
  for (const [dx, dy] of [[0, depth], [depth, 0]]) {
    const shade = ctx.createLinearGradient(cell.x, cell.y, cell.x + dx, cell.y + dy)
    shade.addColorStop(0, 'rgba(40,26,12,.38)')
    shade.addColorStop(1, 'rgba(40,26,12,0)')
    ctx.fillStyle = shade
    ctx.fillRect(cell.x, cell.y, dx || cell.width, dy || cell.height)
  }
  ctx.strokeStyle = 'rgba(70,50,28,.28)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(cell.x, cell.y, cell.width, cell.height)
}

// Shrinks long captions instead of squashing the letters together.
function drawText(ctx, text, x, y, { size, color, family = MONO, style = 'normal', weight = 500, max = STRIP_WIDTH - 70 }) {
  const setFont = function (value) { ctx.font = style + ' ' + weight + ' ' + value + 'px ' + family }
  setFont(size)
  const width = ctx.measureText(text).width
  if (width > max) setFont(size * max / width)
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.fillText(text, x, y)
}

function drawTape(ctx, x, y, angle, color) {
  const width = 132, height = 32, teeth = 5
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.beginPath()
  ctx.moveTo(-width / 2, -height / 2)
  ctx.lineTo(width / 2, -height / 2)
  for (let i = 1; i <= teeth * 2; i++) ctx.lineTo(width / 2 - (i % 2 ? 5 : 0), -height / 2 + height * i / (teeth * 2))
  ctx.lineTo(-width / 2, height / 2)
  for (let i = 1; i <= teeth * 2; i++) ctx.lineTo(-width / 2 + (i % 2 ? 5 : 0), height / 2 - height * i / (teeth * 2))
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
  ctx.clip()
  ctx.fillStyle = 'rgba(255,250,235,.2)'
  for (let stripe = -width / 2; stripe < width / 2; stripe += 16) ctx.fillRect(stripe, -height / 2, 6, height)
  ctx.restore()
}

function today() {
  return new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()
}

// Each frame says how much room it needs around the photos and how to paint itself.
// background() runs before the photos, photo() once per picture, foreground() last.
async function createFilm(caption) {
  return {
    side: 66, top: 46, gap: 36, bottom: caption ? 112 : 62,
    background: function (ctx, height, cells) {
      ctx.fillStyle = '#1b1814'
      ctx.fillRect(0, 0, STRIP_WIDTH, height)
      ctx.fillStyle = '#26211b'
      ctx.fillRect(56, 0, STRIP_WIDTH - 112, height)
      const holes = Math.round(height / 52)
      const step = height / holes
      for (let i = 0; i < holes; i++) {
        for (const x of [16, STRIP_WIDTH - 42]) {
          const y = step * (i + 0.5) - 17
          ctx.beginPath()
          if (ctx.roundRect) ctx.roundRect(x, y, 26, 34, 7)
          else ctx.rect(x, y, 26, 34)
          ctx.fillStyle = '#ece2cd'
          ctx.fill()
          ctx.strokeStyle = 'rgba(0,0,0,.55)'
          ctx.lineWidth = 2
          ctx.stroke()
        }
      }
      cells.forEach(function (cell, index) {
        const y = cell.y - 13
        const amber = '#e2a350'
        drawText(ctx, 'AFTERGLOW 400', STRIP_WIDTH / 2, y, { size: 15, color: amber })
        drawText(ctx, String(index + 1), cell.x + 34, y, { size: 16, color: amber })
        drawText(ctx, index + 1 + 'A', cell.x + cell.width - 18, y, { size: 16, color: amber })
        ctx.beginPath()
        ctx.moveTo(cell.x + 8, y - 11)
        ctx.lineTo(cell.x + 20, y - 5.5)
        ctx.lineTo(cell.x + 8, y)
        ctx.fill()
      })
    },
    photo: drawCover,
    foreground: function (ctx, height) {
      if (caption) drawText(ctx, caption, STRIP_WIDTH / 2, height - 62, { size: 22, color: '#ece2cd', max: 560 })
      drawText(ctx, today(), STRIP_WIDTH / 2, height - 24, { size: 14, color: '#b3a68e' })
    }
  }
}

async function createPolaroid(caption, scale) {
  const paper = paperTile('card', scale)
  return {
    side: 38, top: 42, gap: 24, bottom: 134,
    background: function (ctx, height) {
      fillPaper(ctx, paper, '#f6f1e6', STRIP_WIDTH, height)
      ctx.strokeStyle = 'rgba(120,98,66,.28)'
      ctx.lineWidth = 3
      ctx.strokeRect(1.5, 1.5, STRIP_WIDTH - 3, height - 3)
    },
    photo: function (ctx, image, cell) {
      drawCover(ctx, image, cell)
      drawInset(ctx, cell, 9)
    },
    foreground: function (ctx, height) {
      if (caption) drawText(ctx, caption, STRIP_WIDTH / 2, height - 56, { size: 36, color: '#3a332a', family: SERIF, style: 'italic', max: 620 })
    }
  }
}

const TAPES = ['rgba(198,107,77,.82)', 'rgba(244,232,202,.86)', 'rgba(134,150,112,.84)', 'rgba(219,170,86,.84)']
const TILTS = [-0.012, 0.01, -0.007, 0.013]

async function createKraft(caption, scale) {
  const paper = paperTile('kraft', scale)
  return {
    side: 60, top: 62, gap: 48, bottom: caption ? 104 : 54,
    background: function (ctx, height) { fillPaper(ctx, paper, '#bd9c70', STRIP_WIDTH, height) },
    photo: function (ctx, image, cell, index) {
      const middleX = cell.x + cell.width / 2, middleY = cell.y + cell.height / 2
      ctx.save()
      ctx.translate(middleX, middleY)
      ctx.rotate(TILTS[index % 4])
      ctx.translate(-middleX, -middleY)
      // Shadows ignore the canvas scale, so size them by hand.
      ctx.shadowColor = 'rgba(58,36,14,.45)'
      ctx.shadowBlur = 14 * scale
      ctx.shadowOffsetY = 5 * scale
      ctx.fillStyle = '#faf5ea'
      ctx.fillRect(cell.x - 12, cell.y - 12, cell.width + 24, cell.height + 24)
      ctx.shadowColor = 'transparent'
      drawCover(ctx, image, cell)
      drawTape(ctx, middleX + (index % 2 ? 150 : -150), cell.y - 12, index % 2 ? 0.05 : -0.06, TAPES[index % 4])
      ctx.restore()
    },
    foreground: function (ctx, height) {
      if (caption) drawText(ctx, caption, STRIP_WIDTH / 2, height - 42, { size: 24, color: '#3b2915', max: 600 })
    }
  }
}

async function createKeepsake(caption, scale) {
  const paper = paperTile('card', scale)
  return {
    side: 42, top: 42, gap: 14, bottom: caption ? 122 : 74,
    background: function (ctx, height) {
      fillPaper(ctx, paper, '#f5efe2', STRIP_WIDTH, height)
      ctx.strokeStyle = '#c66b4d'
      ctx.lineWidth = 2
      ctx.strokeRect(17, 17, STRIP_WIDTH - 34, height - 34)
      ctx.lineWidth = 1
      ctx.strokeRect(23, 23, STRIP_WIDTH - 46, height - 46)
    },
    photo: function (ctx, image, cell) {
      drawCover(ctx, image, cell)
      drawInset(ctx, cell, 7)
    },
    foreground: function (ctx, height) {
      if (caption) drawText(ctx, caption, STRIP_WIDTH / 2, height - 72, { size: 32, color: '#37312a', family: SERIF, style: 'italic', max: 600 })
      drawText(ctx, 'AFTERGLOW  •  ' + today(), STRIP_WIDTH / 2, height - 40, { size: 14, color: '#a9553a' })
    }
  }
}

async function createPlain(caption) {
  return {
    side: 0, top: 0, gap: 10, bottom: caption ? 74 : 0,
    background: function (ctx, height) {
      ctx.fillStyle = '#25231e'
      ctx.fillRect(0, 0, STRIP_WIDTH, height)
    },
    photo: drawCover,
    foreground: function (ctx, height) {
      if (caption) drawText(ctx, caption, STRIP_WIDTH / 2, height - 30, { size: 22, color: '#e8dfc9' })
    }
  }
}

async function createHoliday(holiday, caption, scale) {
  const [side, top, bottom] = await Promise.all([
    loadArt(holiday.side, SIDE_TILE, scale),
    loadArt(holiday.top.src, holiday.top.height, scale),
    loadArt(holiday.bottom.src, holiday.bottom.height, scale)
  ])
  return {
    side: 40, top: holiday.top.height, gap: 14, bottom: holiday.bottom.height - holiday.bottom.overlap,
    background: function (ctx, height) {
      ctx.fillStyle = holiday.background
      ctx.fillRect(0, 0, STRIP_WIDTH, height)
      for (let y = 0; y < height; y += SIDE_TILE) ctx.drawImage(side, 0, y, STRIP_WIDTH, SIDE_TILE)
      ctx.drawImage(top, 0, 0, STRIP_WIDTH, holiday.top.height)
    },
    photo: function (ctx, image, cell) {
      ctx.fillStyle = '#fbeed6'
      ctx.fillRect(cell.x - 5, cell.y - 5, cell.width + 10, cell.height + 10)
      drawCover(ctx, image, cell)
    },
    foreground: function (ctx, height) {
      const y = height - holiday.bottom.height
      ctx.drawImage(bottom, 0, y, STRIP_WIDTH, holiday.bottom.height)
      holiday.lettering.forEach(function (line) { drawText(ctx, line.text, STRIP_WIDTH / 2, line.y, { ...line, family: SERIF }) })
      if (caption) drawText(ctx, caption, STRIP_WIDTH / 2, y + holiday.caption.y, holiday.caption)
    }
  }
}

const FRAME_MAKERS = { film: createFilm, polaroid: createPolaroid, kraft: createKraft, grid: createKeepsake, none: createPlain }

function layOut(style, count, asGrid) {
  const { side, top, gap } = style
  const full = STRIP_WIDTH - side * 2
  const cells = []
  let y = top
  const addRow = function (columns, ratio) {
    const width = (full - gap * (columns - 1)) / columns
    const height = Math.round(width / ratio)
    for (let column = 0; column < columns; column++) cells.push({ x: side + column * (width + gap), y, width, height })
    y += height + gap
  }
  if (asGrid && count > 1) {
    // An odd photo leads as a wide one, so the grid never has an empty corner.
    if (count % 2) addRow(1, 3 / 2)
    while (cells.length < count) addRow(2, 1)
  } else {
    while (cells.length < count) addRow(1, 4 / 3)
  }
  return { cells, height: Math.round(y - gap + style.bottom) }
}

// Loads everything a frame needs, then returns a function that draws images into it.
// `single` keeps one photo at full width, for GIF frames.
export async function prepareFrame({ frame, caption, single = false, scale = 1 }) {
  const text = caption.trim().slice(0, 48)
  const holiday = HOLIDAY_FRAMES[frame.replace('-grid', '')]
  const [style] = await Promise.all([
    holiday ? createHoliday(holiday, text, scale) : FRAME_MAKERS[frame](text, scale),
    loadFonts(['500 22px ' + MONO, 'italic 500 36px ' + SERIF, 'italic 600 60px ' + SERIF, '600 96px ' + SERIF])
  ])
  const asGrid = isGridFrame(frame) && !single
  return function (images) {
    const { cells, height } = layOut(style, images.length, asGrid)
    const ctx = createCanvas(STRIP_WIDTH, height, scale)
    style.background(ctx, height, cells)
    images.forEach(function (image, index) { style.photo(ctx, image, cells[index], index) })
    style.foreground(ctx, height)
    return { canvas: ctx.canvas, cells, height }
  }
}

export async function renderStrip({ photos, frame, caption }) {
  const [draw, images] = await Promise.all([prepareFrame({ frame, caption }), Promise.all(photos.map(loadPhoto))])
  return draw(images).canvas
}

export function canvasToBlob(canvas, type, quality) {
  return new Promise(function (resolve, reject) {
    canvas.toBlob(function (blob) {
      if (blob) resolve(blob)
      else reject(new Error('The image could not be saved.'))
    }, type, quality)
  })
}
