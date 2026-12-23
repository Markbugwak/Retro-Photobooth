import { useEffect, useRef, useState } from 'react'
import { STRIP_WIDTH, isGridFrame, loadPhoto, prepareFrame } from './strip.js'

let blankPhoto = null
function getBlankPhoto() {
  if (blankPhoto) return blankPhoto
  blankPhoto = document.createElement('canvas')
  blankPhoto.width = 4
  blankPhoto.height = 3
  const ctx = blankPhoto.getContext('2d')
  ctx.fillStyle = '#36332c'
  ctx.fillRect(0, 0, 4, 3)
  return blankPhoto
}

// Shows the exact picture that will be saved. `empty` fills the blank photo; `renderTools` adds controls over each photo.
export default function StripPreview({ photos, frame, caption, empty, renderTools }) {
  const canvasRef = useRef(null)
  const [drawn, setDrawn] = useState(null)

  useEffect(function () {
    let cancelled = false
    const update = async function () {
      const [draw, images] = await Promise.all([prepareFrame({ frame, caption }), Promise.all(photos.map(loadPhoto))])
      if (cancelled) return
      const { canvas, cells, height } = draw(images.length ? images : [getBlankPhoto()])
      const target = canvasRef.current
      target.width = canvas.width
      target.height = canvas.height
      target.getContext('2d').drawImage(canvas, 0, 0)
      setDrawn({ cells, height, photos })
    }
    update().catch(function () {})
    return function () { cancelled = true }
  }, [photos, frame, caption])

  const place = function (cell) {
    return {
      left: cell.x / STRIP_WIDTH * 100 + '%',
      top: cell.y / drawn.height * 100 + '%',
      width: cell.width / STRIP_WIDTH * 100 + '%',
      height: cell.height / drawn.height * 100 + '%'
    }
  }

  return <div className="photo-strip" data-layout={isGridFrame(frame) ? 'grid' : 'strip'}>
    <canvas ref={canvasRef} width="720" height="720" role="img" aria-label={photos.length ? 'Your strip with ' + photos.length + ' photos' : 'Empty strip'} />
    {drawn && (drawn.photos.length
      ? drawn.photos.map(function (photo, index) { return <div className="strip-photo" key={photo.id} style={place(drawn.cells[index])}>{renderTools && renderTools(photo, index)}</div> })
      : <div className="empty-strip" style={place(drawn.cells[0])}>{empty}</div>)}
  </div>
}
