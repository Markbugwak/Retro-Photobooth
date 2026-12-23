import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import LiveView from './LiveView.jsx'
import StripPreview from './StripPreview.jsx'
import { FILTERS, filterCanvas } from './filters.js'
import { CLIP_HEIGHT, CLIP_INTERVAL, CLIP_LENGTH, CLIP_WIDTH, makeGif } from './gif.js'
import { FRAMES, canvasToBlob, isGridFrame, renderStrip } from './strip.js'

// `shots` is how many photos the booth takes, `keep` is how many end up on the strip.
const SIZES = [
  { id: '2', name: '2 photos', shots: 2, keep: 2 },
  { id: '3', name: '3 photos', shots: 3, keep: 3 },
  { id: '4', name: '4 photos', shots: 4, keep: 4 },
  { id: 'pick', name: 'Take 8,\npick 4', shots: 8, keep: 4 }
]

// The part of the camera picture that becomes a 4:3 photo.
function getCrop(video) {
  const ratio = 4 / 3
  let x = 0, y = 0, width = video.videoWidth, height = video.videoHeight
  if (width / height > ratio) {
    width = height * ratio
    x = (video.videoWidth - width) / 2
  } else {
    height = width / ratio
    y = (video.videoHeight - height) * (window.matchMedia('(max-width: 700px)').matches ? 0.5 : 0.38)
  }
  return { x, y, width, height }
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.download = filename
  link.href = url
  link.click()
  window.setTimeout(function () { URL.revokeObjectURL(url) }, 60000)
}

export default function App() {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const timersRef = useRef([])
  const captureLockRef = useRef(false)
  const clipRef = useRef({ timer: null, frames: [] })
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [photos, setPhotos] = useState([])
  const [sizeId, setSizeId] = useState('4')
  const [picks, setPicks] = useState([])
  const [pickNotice, setPickNotice] = useState('')
  const [filter, setFilter] = useState('vintage')
  const [frame, setFrame] = useState('film')
  const [caption, setCaption] = useState('A LITTLE MOMENT, FOREVER.')
  const [countdown, setCountdown] = useState(null)
  const [shooting, setShooting] = useState(false)
  const [facing, setFacing] = useState('user')
  const [timerSeconds, setTimerSeconds] = useState(3)
  const [autoSequence, setAutoSequence] = useState(true)
  const [flash, setFlash] = useState(false)
  const [cameraChoices, setCameraChoices] = useState(1)
  const [notice, setNotice] = useState('')
  const [downloadType, setDownloadType] = useState('png')
  const [confirmReset, setConfirmReset] = useState(false)
  const [mirrorSaved, setMirrorSaved] = useState(true)
  const [helpOpen, setHelpOpen] = useState(false)
  const [gif, setGif] = useState(null)
  const [gifStatus, setGifStatus] = useState('idle')
  const [gifPlaying, setGifPlaying] = useState(function () { return !window.matchMedia('(prefers-reduced-motion: reduce)').matches })
  const [feedbackRating, setFeedbackRating] = useState(5)
  const [feedbackType, setFeedbackType] = useState('Suggestion')
  const [feedbackMessage, setFeedbackMessage] = useState('')
  const [feedbackName, setFeedbackName] = useState('')
  const [feedbackError, setFeedbackError] = useState('')
  const [feedbackStatus, setFeedbackStatus] = useState('idle')

  const size = SIZES.find(function (item) { return item.id === sizeId })
  const slots = size.shots
  const picking = size.shots > size.keep
  // The photos on the final strip: everything taken, or the chosen favorites in the order they were tapped.
  const stripPhotos = useMemo(function () {
    if (!picking) return photos
    return picks.map(function (id) { return photos.find(function (photo) { return photo.id === id }) }).filter(Boolean)
  }, [photos, picks, picking])
  const allShotsTaken = photos.length >= slots
  const stripReady = stripPhotos.length >= size.keep
  const picksLeft = size.keep - stripPhotos.length
  // In pick mode, saving waits for the full set of favorites.
  const canSave = stripPhotos.length > 0 && (!picking || stripReady)

  // Stops recording and hands back the moments leading up to now.
  const endClip = useCallback(function () {
    const frames = clipRef.current.frames
    window.clearInterval(clipRef.current.timer)
    clipRef.current = { timer: null, frames: [] }
    return frames
  }, [])

  const clearTimers = useCallback(function () {
    endClip()
    timersRef.current.forEach(function (timer) { window.clearTimeout(timer) })
    timersRef.current = []
    captureLockRef.current = false
    setCountdown(null)
    setShooting(false)
  }, [endClip])

  const later = useCallback(function (fn, ms) {
    const id = window.setTimeout(function () {
      timersRef.current = timersRef.current.filter(function (timer) { return timer !== id })
      fn()
    }, ms)
    timersRef.current.push(id)
    return id
  }, [])

  const stopCamera = useCallback(function () {
    clearTimers()
    if (streamRef.current) streamRef.current.getTracks().forEach(function (track) { track.stop() })
    streamRef.current = null
    setCameraOn(false)
  }, [clearTimers])

  const startCamera = useCallback(async function (mode) {
    const selectedMode = mode || facing
    setCameraError('')
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access needs HTTPS or localhost. Open this site in Safari or Chrome, not inside a social app.')
      return
    }
    if (streamRef.current) streamRef.current.getTracks().forEach(function (track) { track.stop() })
    streamRef.current = null
    setCameraOn(false)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: selectedMode }, width: { ideal: 1280 }, height: { ideal: 960 } }
      })
      streamRef.current = stream
      const video = videoRef.current
      if (!video) throw new Error('Camera preview is not ready.')
      video.srcObject = stream
      video.muted = true
      video.playsInline = true
      setCameraOn(true)
      await new Promise(function (resolve, reject) {
        if (video.readyState >= 2) {
          resolve()
          return
        }
        const onReady = function () {
          cleanup()
          resolve()
        }
        const onError = function () {
          cleanup()
          reject(new Error('The camera preview could not load.'))
        }
        const cleanup = function () {
          video.removeEventListener('loadedmetadata', onReady)
          video.removeEventListener('error', onError)
        }
        video.addEventListener('loadedmetadata', onReady, { once: true })
        video.addEventListener('error', onError, { once: true })
        if (video.readyState >= 1 && video.videoWidth) {
          cleanup()
          resolve()
        }
      })
      await video.play()
      setFacing(selectedMode)
      setCameraError('')
      if (navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices()
        setCameraChoices(devices.filter(function (device) { return device.kind === 'videoinput' }).length)
      }
    } catch (error) {
      if (streamRef.current) streamRef.current.getTracks().forEach(function (track) { track.stop() })
      streamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
      setCameraOn(false)
      const name = error && error.name
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError('Camera permission was denied. Allow camera access in your browser’s site settings, then tap Retry.')
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError('No camera was found on this device. Connect a camera and try again.')
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setCameraError('Your camera may be in use by another app. Close other camera apps and retry.')
      } else {
        setCameraError('We could not start the camera. Try Safari or Chrome, check camera permission, and retry.')
      }
    }
  }, [facing])

  useEffect(function () {
    return function () {
      endClip()
      timersRef.current.forEach(function (timer) { window.clearTimeout(timer) })
      if (streamRef.current) streamRef.current.getTracks().forEach(function (track) { track.stop() })
    }
  }, [endClip])

  useEffect(function () {
    if (cameraOn && videoRef.current && streamRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      videoRef.current.play().catch(function () {})
    }
  }, [cameraOn])

  // Rebuild the GIF whenever the photos or their look change, but never while the camera is counting down.
  useEffect(function () {
    if (shooting) return
    if (!canSave) {
      setGif(null)
      setGifStatus('idle')
      return
    }
    let cancelled = false
    setGifStatus('working')
    const timer = window.setTimeout(async function () {
      try {
        const result = await makeGif({ photos: stripPhotos, frame: frame, caption: caption, isCancelled: function () { return cancelled } })
        if (cancelled || !result) return
        setGif({ ...result, url: URL.createObjectURL(result.blob) })
        setGifStatus('ready')
      } catch (_) {
        if (cancelled) return
        setGif(null)
        setGifStatus('error')
      }
    }, 350)
    return function () {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [stripPhotos, canSave, frame, caption, shooting])

  useEffect(function () {
    if (!gif) return
    return function () { URL.revokeObjectURL(gif.url) }
  }, [gif])

  // Draws the current camera view, cropped to 4:3 and mirrored like the saved photo.
  const grabFrame = useCallback(function (width, height) {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight || !streamRef.current) return null
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const crop = getCrop(video)
    if (facing === 'user' && mirrorSaved) {
      ctx.translate(width, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
    return canvas
  }, [facing, mirrorSaved])

  // Records small frames during the countdown, keeping only the last couple of seconds for the GIF.
  const beginClip = useCallback(function () {
    endClip()
    const clip = { timer: null, frames: [] }
    clip.timer = window.setInterval(function () {
      const canvas = grabFrame(CLIP_WIDTH, CLIP_HEIGHT)
      if (!canvas) return
      const now = performance.now()
      clip.frames = clip.frames.filter(function (item) { return now - item.at < CLIP_LENGTH })
      clip.frames.push({ canvas: filterCanvas(canvas, filter, { grain: false }), at: now })
    }, CLIP_INTERVAL)
    clipRef.current = clip
  }, [endClip, filter, grabFrame])

  const takePhoto = useCallback(function () {
    const clip = endClip()
    const canvas = grabFrame(960, 720)
    if (!canvas) return null
    return { src: filterCanvas(canvas, filter).toDataURL('image/jpeg', 0.94), clip: clip }
  }, [endClip, filter, grabFrame])

  const captureOne = useCallback(function () {
    const shot = takePhoto()
    if (!shot) return false
    const photo = { id: String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8), ...shot }
    setPhotos(function (current) {
      if (current.length >= slots) return current
      return current.concat(photo)
    })
    setFlash(true)
    later(function () { setFlash(false) }, 140)
    return true
  }, [later, slots, takePhoto])

  const runSequence = useCallback(function (remaining) {
    // startCapture owns the capture lock for the entire sequence, so do not
    // reject the sequence merely because that lock is already active.
    if (!streamRef.current) {
      captureLockRef.current = false
      setShooting(false)
      setCountdown(null)
      setNotice('Camera disconnected before the photo was captured. Turn it on and try again.')
      return
    }
    if (remaining <= 0) {
      captureLockRef.current = false
      setShooting(false)
      setCountdown(null)
      return
    }
    setCountdown(timerSeconds)
    beginClip()
    const tick = function (value) {
      if (!streamRef.current) {
        clearTimers()
        return
      }
      if (value > 1) {
        setCountdown(value - 1)
        later(function () { tick(value - 1) }, 1000)
      } else {
        setCountdown('SMILE!')
        later(function () {
          if (!streamRef.current) {
            clearTimers()
            return
          }
          const photoTaken = captureOne()
          setCountdown(null)
          if (!photoTaken) {
            captureLockRef.current = false
            setShooting(false)
            setNotice('The camera frame is not ready yet. Please wait for the live preview, then try again.')
            return
          }
          setNotice('Photo captured!');
          const nextRemaining = remaining - 1
          if (autoSequence && nextRemaining > 0) {
            later(function () { runSequence(nextRemaining) }, 950)
          } else {
            captureLockRef.current = false
            setShooting(false)
          }
        }, 380)
      }
    }
    later(function () { tick(timerSeconds) }, 1000)
  }, [autoSequence, beginClip, captureOne, clearTimers, later, timerSeconds])

  const startCapture = function () {
    if (!cameraOn || captureLockRef.current || allShotsTaken) return
    captureLockRef.current = true
    setShooting(true)
    runSequence(autoSequence ? slots - photos.length : 1)
  }

  const cancelCapture = function () {
    clearTimers()
    setNotice('Countdown cancelled. Your existing photos are safe.')
  }

  const removePhoto = function (id) {
    setPhotos(function (current) { return current.filter(function (photo) { return photo.id !== id }) })
    setNotice('Photo removed. You can take another one.')
  }

  const retakePhoto = function (id) {
    const targetIndex = photos.findIndex(function (photo) { return photo.id === id })
    if (targetIndex < 0 || !cameraOn || captureLockRef.current) {
      setNotice('Turn on the camera to retake this photo.')
      return
    }
    captureLockRef.current = true
    setShooting(true)
    setCountdown(timerSeconds)
    beginClip()
    const tick = function (value) {
      if (!streamRef.current) { clearTimers(); return }
      if (value > 1) {
        setCountdown(value - 1)
        later(function () { tick(value - 1) }, 1000)
      } else {
        setCountdown('SMILE!')
        later(function () {
          const shot = takePhoto()
          if (!shot) { clearTimers(); return }
          setPhotos(function (current) { return current.map(function (photo, index) { return index === targetIndex ? { id: photo.id, ...shot } : photo }) })
          setFlash(true)
          later(function () { setFlash(false) }, 140)
          setCountdown(null); setShooting(false); captureLockRef.current = false
        }, 380)
      }
    }
    later(function () { tick(timerSeconds) }, 1000)
  }

  const resetPhotos = function () {
    clearTimers()
    setPhotos([])
    setPicks([])
    setPickNotice('')
    setConfirmReset(false)
    setNotice('Fresh roll, fresh memories.')
  }

  const chooseSize = function (next) {
    if (next.shots < photos.length) {
      setNotice(picking ? 'You’ve already taken ' + photos.length + ' photos. Start a fresh roll to change the strip size.' : 'Remove a photo first if you want a shorter strip. Your photos were not deleted.')
      return
    }
    setPicks([])
    setPickNotice('')
    setSizeId(next.id)
  }

  const togglePick = function (id) {
    if (picks.includes(id)) {
      setPicks(picks.filter(function (pick) { return pick !== id }))
      setPickNotice('')
    } else if (picks.length >= size.keep) {
      setPickNotice('You already have ' + size.keep + '. Tap a chosen photo to swap it out.')
    } else {
      setPicks(picks.concat(id))
      setPickNotice('')
    }
  }

  const scrollToPicker = function () {
    document.getElementById('picker')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  // Once the eighth photo lands, bring the photographer to the choosing part.
  const pickReady = picking && allShotsTaken
  useEffect(function () {
    if (pickReady) scrollToPicker()
  }, [pickReady])

  const downloadStrip = async function (type) {
    if (!canSave) return
    try {
      const canvas = await renderStrip({ photos: stripPhotos, frame: frame, caption: caption })
      const blob = await canvasToBlob(canvas, type === 'jpeg' ? 'image/jpeg' : 'image/png', 0.95)
      saveBlob(blob, 'afterglow-photobooth.' + type)
      setNotice(isGridFrame(frame) ? 'Your 2×2 keepsake is ready to keep.' : 'Your strip is ready to keep.')
    } catch (_) {
      setNotice('One photo could not be prepared. Please try downloading again.')
    }
  }

  const shareFile = async function (file, title) {
    if (!navigator.share || !navigator.canShare) {
      setNotice('Sharing is not supported in this browser. Use Download instead.')
      return
    }
    try {
      if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: title })
      else setNotice('Sharing this image is not supported here. Use Download instead.')
    } catch (error) { if (error.name !== 'AbortError') setNotice('Could not open the share sheet. Try Download instead.') }
  }

  const shareStrip = async function () {
    const type = downloadType === 'jpeg' ? 'image/jpeg' : 'image/png'
    try {
      const canvas = await renderStrip({ photos: stripPhotos, frame: frame, caption: caption })
      const blob = await canvasToBlob(canvas, type, 0.95)
      await shareFile(new File([blob], 'afterglow-photobooth.' + (downloadType === 'jpeg' ? 'jpg' : 'png'), { type: type }), 'My Afterglow photo strip')
    } catch (_) {
      setNotice('One photo could not be prepared. Please try sharing again.')
    }
  }

  const shareGif = function () {
    shareFile(new File([gif.blob], 'afterglow-photobooth.gif', { type: 'image/gif' }), 'My Afterglow GIF')
  }

  const scrollToBooth = function (start) {
    document.getElementById('booth')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    if (start && !cameraOn) later(function () { startCamera() }, 350)
  }

  const submitFeedback = async function (event) {
    event.preventDefault()
    const message = feedbackMessage.trim()
    if (!message) {
      setFeedbackError('Please share a review or suggestion before sending.')
      return
    }

    setFeedbackError('')
    setFeedbackStatus('sending')

    const formData = new FormData()
    formData.append('feedback_type', feedbackType)
    formData.append('rating', feedbackRating + '/5')
    formData.append('name', feedbackName.trim() || 'Anonymous')
    formData.append('message', message)
    formData.append('_subject', '[Afterglow] ' + feedbackType + ' (' + feedbackRating + '/5)')
    formData.append('_source', 'Afterglow Photobooth')

    try {
      const response = await fetch('https://formspree.io/f/xgaokjqv', {
        method: 'POST',
        body: formData,
        headers: { Accept: 'application/json' }
      })
      if (!response.ok) {
        let details = null
        try { details = await response.json() } catch (_) {}
        const reason = details && Array.isArray(details.errors) && details.errors[0] && details.errors[0].message
        throw new Error(reason || 'We could not send your feedback. Please try again in a moment.')
      }
      setFeedbackStatus('success')
      setFeedbackMessage('')
      setFeedbackName('')
      setFeedbackRating(5)
      setFeedbackType('Suggestion')
    } catch (error) {
      setFeedbackStatus('error')
      setFeedbackError(error.message || 'Something went wrong while sending your feedback. Please try again.')
    }
  }

  const gifReady = gifStatus === 'ready' && !shooting

  return (
    <div className="app-shell" id="top">
      <div className="grain" aria-hidden="true" />
      <header className="topbar">
        <a href="#top" className="brand" aria-label="Afterglow home"><span className="brand-mark">a.</span><span>AFTERGLOW <small>ANALOG PHOTO CLUB</small></span></a>
        <nav><a href="#booth">THE BOOTH</a><a href="#about">OUR PROMISE</a></nav>
        <button className="top-cta" onClick={function () { scrollToBooth(true) }}>OPEN THE BOOTH <span>↗</span></button>
      </header>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow"><span>✳</span> YOUR MOMENT, YOUR LITTLE TIME CAPSULE</p>
            <h1>Keep the<br /><em>good</em> stuff.</h1>
            <p className="hero-description">The flash. The blur. The moment right before everyone says cheese. Make a tiny time capsule, one frame at a time.</p>
            <button className="primary-button" onClick={function () { scrollToBooth(true) }}>START TAKING PHOTOS <span>↗</span></button>
            <p className="privacy-note">♡ Your photos never leave this device.</p>
          </div>
          <div className="hero-art" aria-label="A sample retro photo strip">
            <div className="hero-strip-sample"><div className="sample-photo sample-a"><span>✳</span></div><div className="sample-photo sample-b"><span>☼</span></div><div className="sample-photo sample-c"><span>✦</span></div><div className="sample-strip-caption">KEEP THE GOOD STUFF · 2026</div></div>
            <div className="sun-stamp">MADE OF<br />MOMENTS <span>✳</span></div>
            <div className="scribble-note">little things<br />last forever <span>↙</span></div>
          </div>
          <div className="hero-bottom"><span>MADE OF MOMENTS</span><span>NO ACCOUNT. NO UPLOADS.</span><span>↓ MAKE YOUR STRIP</span></div>
        </section>

        <section className="how-to-section" id="how-to" aria-labelledby="how-to-title">
          <div className="how-to-heading">
            <p className="eyebrow">✳ NEW HERE? START WITH THE BASICS</p>
            <h2 id="how-to-title">Your first roll, <em>made easy.</em></h2>
            <p>Four little steps between you and a keepsake worth keeping.</p>
          </div>
          <div className="how-to-grid">
            <article className="how-to-step"><span className="how-to-number">01</span><span className="how-to-icon">◎</span><h3>Set the scene</h3><p>Find a bright spot, place your device steadily, and gather everyone in the frame.</p></article>
            <article className="how-to-step"><span className="how-to-number">02</span><span className="how-to-icon">▣</span><h3>Allow your camera</h3><p>Tap <strong>Turn On Camera</strong> and allow access when your browser asks. If blocked, check the site’s camera permission and retry.</p></article>
            <article className="how-to-step"><span className="how-to-number">03</span><span className="how-to-icon">✳</span><h3>Make it yours</h3><p>Pick a film mood, frame style, strip size, and optional caption. Choose a countdown, then tap <strong>Start Photo Sequence</strong>.</p></article>
            <article className="how-to-step"><span className="how-to-number">04</span><span className="how-to-icon">↻</span><h3>Keep the good stuff</h3><p>Retake or remove any photo, then download your finished strip or moving GIF. Your photos stay on your device unless you choose to share them.</p></article>
          </div>
          <div className="how-to-footer"><span><strong>Little tip:</strong> Auto-take remaining photos is on by default. Turn it off if you want to take one photo at a time.</span><button className="how-to-jump" onClick={function () { scrollToBooth(false) }}>LET’S MAKE A STRIP <span>↓</span></button></div>
        </section>

        <section className="booth-section" id="booth">
          <div className="section-heading"><div><p className="eyebrow">✳ YOUR VERY OWN LITTLE PHOTO STUDIO</p><h2>Come on in<span>.</span></h2></div><p className="section-note">Find the light. Gather your people.<br />The best photos are never planned.</p><button className="booth-help-button" onClick={function () { setHelpOpen(true) }} aria-label="How to use" title="How to use" aria-haspopup="dialog" aria-expanded={helpOpen}><span aria-hidden="true">?</span></button></div>
          {helpOpen && <div className="help-backdrop" onClick={function (event) { if (event.target === event.currentTarget) setHelpOpen(false) }}>
            <section className="help-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">
              <button className="help-close" onClick={function () { setHelpOpen(false) }} aria-label="Close help guide">×</button>
              <p className="eyebrow">✳ A LITTLE HELP, RIGHT HERE</p>
              <h3 id="help-title">Your quick-start guide<span>.</span></h3>
              <p className="help-intro">No fuss. Just follow these steps and make a little memory.</p>
              <ol className="help-steps">
                <li><span>01</span><div><strong>Turn on your camera</strong><p>Tap <b>Turn On Camera</b> and allow camera permission in your browser.</p></div></li>
                <li><span>02</span><div><strong>Choose your look</strong><p>Pick a film mood, frame, strip size, and optional caption from the controls. Can’t decide? Take 8 and keep your best 4.</p></div></li>
                <li><span>03</span><div><strong>Get into position</strong><p>Check the live preview, find good light, then choose a 3, 5, or 10-second countdown.</p></div></li>
                <li><span>04</span><div><strong>Take your photos</strong><p>Tap <b>Start Photo Sequence</b>. Auto-take captures the remaining frames; turn it off to take one at a time. Keep moving during the countdown: the last two seconds before each photo become your GIF.</p></div></li>
                <li><span>05</span><div><strong>Save your keepsake</strong><p>Use ↻ to retake or × to remove a frame, then download your finished strip or moving GIF.</p></div></li>
              </ol>
              <div className="help-note"><strong>Good to know</strong><p>Your photos stay in this browser on your device. Download your strip before closing or refreshing the page to keep a copy.</p></div>
              <button className="primary-button help-done" onClick={function () { setHelpOpen(false) }}>GOT IT — LET’S GO <span>↗</span></button>
            </section>
          </div>}
          <div className="booth-layout">
            <div className="camera-card">
              <div className="card-topline"><span><i className={cameraOn ? 'status-dot live' : 'status-dot'} /> {cameraOn ? 'CAMERA IS READY' : 'CAMERA STANDBY'}</span><span>YOUR PHOTOS STAY ON THIS DEVICE</span></div>
              <div className="viewfinder">
                <video ref={videoRef} autoPlay playsInline muted className={'live-video ' + (facing === 'user' ? 'mirror' : '')} style={{ display: cameraOn ? 'block' : 'none' }} />
                {cameraOn && <LiveView videoRef={videoRef} filter={filter} mirrored={facing === 'user'} getCrop={getCrop} />}
                {!cameraOn && <div className="camera-placeholder"><div className="placeholder-camera">◎</div><p>YOUR NEXT FAVORITE PHOTO<br />STARTS RIGHT HERE.</p><span>ALLOW CAMERA ACCESS TO BEGIN</span></div>}
                <div className="viewfinder-corners"><i/><i/><i/><i/></div><div className="camera-composition-guides" aria-hidden="true"><i/><i/></div><div className="viewfinder-label">AFTERGLOW / LIVE VIEW</div><div className="viewfinder-counter">{String(photos.length).padStart(2, '0')} <span>/ {String(slots).padStart(2, '0')}</span></div>
                {flash && <div className="capture-flash" aria-hidden="true" />}
                {countdown !== null && <div className="countdown-overlay" aria-live="assertive" aria-atomic="true">{typeof countdown === 'number' ? countdown : <span className="smile-text">{countdown}</span>}<button className="cancel-countdown" onClick={cancelCapture}>CANCEL</button></div>}
              </div>
              {cameraError && <div className="error-message" role="alert"><p>{cameraError}</p><button onClick={function () { startCamera(facing) }}>RETRY CAMERA</button><small>Tip: if this page is inside Instagram or Messenger, open it in Safari or Chrome.</small></div>}
              <div className="camera-actions">
                {!cameraOn ? <button className="primary-button camera-start" onClick={function () { startCamera() }}>◎ &nbsp; TURN ON CAMERA</button> : <button className="primary-button shutter-button" onClick={pickReady ? scrollToPicker : startCapture} disabled={shooting || (allShotsTaken && !picking)}><span className="shutter-icon">●</span>{shooting ? 'GET READY…' : pickReady ? 'PICK YOUR FAVORITES ↓' : allShotsTaken ? 'YOUR STRIP IS READY' : autoSequence ? 'START PHOTO SEQUENCE' : 'TAKE A PHOTO'}</button>}
                {cameraOn && cameraChoices > 1 && <button className="icon-button" title="Switch camera" aria-label="Switch camera" onClick={function () { startCamera(facing === 'user' ? 'environment' : 'user') }}>⇄</button>}
                {cameraOn && <button className="text-button" onClick={stopCamera}>TURN OFF</button>}
              </div>
              <div className="capture-options"><label>COUNTDOWN<select value={timerSeconds} onChange={function (e) { setTimerSeconds(Number(e.target.value)) }}><option value="3">3 seconds</option><option value="5">5 seconds</option><option value="10">10 seconds</option></select></label><label className="toggle-option"><input type="checkbox" checked={autoSequence} onChange={function (e) { setAutoSequence(e.target.checked) }} /> Auto-take remaining photos</label></div>
              <div className="camera-hint"><span>✳</span> TIP: YOU CAN RETAKE OR REMOVE ANY PHOTO BELOW.</div>
              {notice && <p className="notice-message" role="status">{notice}</p>}
            </div>

            <aside className="control-panel">
              <div className="panel-header"><span>MAKE IT YOURS</span><span className="panel-number">{photos.length} / {slots}</span></div>
              <div className="control-group"><div className="control-title"><span>PHOTO STRIP</span><span>CHOOSE A SIZE</span></div><div className="choice-row">{SIZES.map(function (item) { return <button key={item.id} aria-pressed={sizeId === item.id} className={sizeId === item.id ? 'choice active' : 'choice'} disabled={shooting} onClick={function () { chooseSize(item) }}>{item.name}</button> })}</div></div>
              <div className="control-group"><div className="control-title"><span>FILM MOOD</span><span>CHOOSE YOUR TONE</span></div><div className="filter-grid">{FILTERS.map(function (item) { return <button key={item.id} aria-pressed={filter === item.id} className={filter === item.id ? 'filter-choice active' : 'filter-choice'} onClick={function () { setFilter(item.id) }}><span className={'filter-swatch swatch-' + item.id} aria-hidden="true"><span>Ag</span></span><span>{item.name}</span></button> })}</div></div>
              <div className="control-group"><div className="control-title"><span>FRAME STYLE</span><span>MAKE IT YOURS</span></div><div className="frame-options">{FRAMES.map(function (item) { return <button key={item.id} aria-pressed={frame === item.id} className={frame === item.id ? 'frame-choice active' : 'frame-choice'} onClick={function () { setFrame(item.id) }}><span className={'frame-swatch frame-' + item.id}><i/><i/><i/><i/></span><span>{item.name}</span></button> })}</div></div>
              <div className="control-group caption-group"><label className="control-title" htmlFor="caption"><span>YOUR CAPTION</span><span>OPTIONAL</span></label><input id="caption" value={caption} maxLength={48} onChange={function (e) { setCaption(e.target.value) }} placeholder="A little moment, forever." /></div>
              <div className="control-group mirror-control"><label><input type="checkbox" checked={mirrorSaved} onChange={function (e) { setMirrorSaved(e.target.checked) }} /> Save selfies mirrored</label></div>
              <div className="strip-progress"><div className="progress-copy"><span>YOUR PHOTOS</span><span>{photos.length} OF {slots}</span></div><div className="progress-track"><span style={{ width: Math.min(100, photos.length / slots * 100) + '%' }}/></div></div>
              <button className="reset-button" onClick={function () { setConfirmReset(true) }}>↺ &nbsp; START A FRESH ROLL</button>
              {confirmReset && <div className="confirm-reset"><p>Clear all {photos.length} photos and start over?</p><button onClick={resetPhotos}>YES, START OVER</button><button onClick={function () { setConfirmReset(false) }}>KEEP MY PHOTOS</button></div>}
            </aside>
          </div>

          <div className="result-section" id="keepsake">
            <div className="result-heading"><div><p className="eyebrow">✳ THE LITTLE THINGS, DEVELOPED</p><h3>{stripReady ? 'Your strip is ready' : 'Your keepsake'}<span>.</span></h3></div><span className="result-count">{stripPhotos.length} / {size.keep} PHOTOS</span></div>
            {picking && photos.length > 0 && <section className="picker" id="picker" aria-labelledby="picker-title">
              <div className="picker-heading">
                <h4 id="picker-title">Pick your {size.keep} favorites</h4>
                <p role="status">{pickNotice || (stripReady ? 'All set. Tap a photo to swap it out.' : 'Tap them in the order you want on the strip. ' + picksLeft + ' to go.')}</p>
              </div>
              <div className="picker-grid">
                {photos.map(function (photo, index) {
                  const place = picks.indexOf(photo.id) + 1
                  return <div className={'picker-item' + (place ? ' picked' : stripReady ? ' resting' : '')} key={photo.id}>
                    <button className="picker-photo" aria-pressed={place > 0} aria-label={'Photo ' + (index + 1) + (place ? ', number ' + place + ' on your strip' : '')} onClick={function () { togglePick(photo.id) }}><img src={photo.src} alt="" /><span className="picker-badge" aria-hidden="true">{place || ''}</span></button>
                    <button className="picker-retake" aria-label={'Retake photo ' + (index + 1)} title="Retake this photo" disabled={!cameraOn || shooting} onClick={function () { retakePhoto(photo.id) }}>↻</button>
                  </div>
                })}
              </div>
            </section>}
            <div className="result-layout">
              <div className="strip-stage">
              <StripPreview photos={stripPhotos} frame={frame} caption={caption}
                empty={picking && photos.length ? <><span>✳</span><p>YOUR FAVORITES<br />WILL LIVE HERE</p><small>PICK {size.keep} PHOTOS ABOVE</small></> : <><span>✳</span><p>YOUR MEMORIES<br />WILL LIVE HERE</p><small>TAKE YOUR FIRST PHOTO TO BEGIN</small></>}
                renderTools={picking ? null : function (photo, index) { return <div className="photo-tools"><button aria-label={'Retake photo ' + (index + 1)} title="Retake this photo" disabled={!cameraOn || shooting} onClick={function () { retakePhoto(photo.id) }}>↻</button><button aria-label={'Delete photo ' + (index + 1)} title="Delete this photo" onClick={function () { removePhoto(photo.id) }}>×</button></div> }} />
              {canSave && <figure className="gif-card">
                <div className="gif-screen" aria-busy={gifStatus === 'working'}>
                  {gif ? <img src={gifPlaying ? gif.url : gif.poster} width={gif.width} height={gif.height} alt="Moving GIF of the moments before each photo" /> : <p>{gifStatus === 'error' ? 'We couldn’t make your GIF. Change the frame or retake a photo to try again.' : 'Making your GIF…'}</p>}
                  {gif && <button className="gif-toggle" onClick={function () { setGifPlaying(!gifPlaying) }} aria-label={gifPlaying ? 'Pause GIF' : 'Play GIF'} title={gifPlaying ? 'Pause' : 'Play'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={gifPlaying ? 'M4 3h3v10H4zM9 3h3v10H9z' : 'M5 3l8 5-8 5z'} /></svg></button>}
                </div>
                <figcaption>THE MOMENTS IN BETWEEN</figcaption>
                <button className="secondary-button" disabled={!gifReady} onClick={function () { saveBlob(gif.blob, 'afterglow-photobooth.gif'); setNotice('Your GIF is ready to keep.') }}>{gifStatus === 'working' ? 'MAKING YOUR GIF…' : 'DOWNLOAD GIF ↓'}</button>
                {typeof navigator !== 'undefined' && navigator.share && <button className="secondary-button" disabled={!gifReady} onClick={shareGif}>SHARE GIF ↗</button>}
              </figure>}
              </div>
              <div className="download-card"><span className="download-icon">↘</span><p className="eyebrow">A MEMORY TO KEEP</p><h4>{stripReady ? 'A little piece of today.' : 'Ready when you are.'}</h4><p className="download-description">Your photos stay in this browser. Retake or remove a frame any time before saving your strip.</p>
                <button className="primary-button download-button" disabled={!canSave} onClick={function () { downloadStrip(downloadType) }}>{picking && photos.length > 0 && !stripReady ? 'PICK ' + picksLeft + ' MORE TO DOWNLOAD' : <>DOWNLOAD YOUR STRIP <span>↓</span></>}</button>
                <button className="format-link" onClick={function () { setDownloadType(downloadType === 'png' ? 'jpeg' : 'png') }}>Format: {downloadType.toUpperCase()} · change</button>
                {typeof navigator !== 'undefined' && navigator.share && <button className="secondary-button" disabled={!canSave} onClick={shareStrip}>SHARE / SAVE TO PHOTOS ↗</button>}
                <small>MADE WITH A LITTLE NOSTALGIA. STORED ON YOUR DEVICE.</small>
              </div>
            </div>
          </div>
        </section>
        <section className="closing-note" id="about"><span className="closing-star">✳</span><p>Some days deserve<br /><em>to be kept.</em></p><span className="closing-small">YOUR PHOTOS NEVER LEAVE THIS DEVICE.</span></section>
        <section className="feedback-section" id="feedback" aria-labelledby="feedback-title">
          <div className="feedback-heading">
            <p className="eyebrow">✳ HELP US MAKE AFTERGLOW BETTER</p>
            <h2 id="feedback-title">Your thoughts, <em>developed.</em></h2>
            <p>Enjoyed your little photo session? Something could work better? Leave a review or tell us what you’d love to see next.</p>
          </div>
          <form className="feedback-form" onSubmit={submitFeedback}>
            <div className="feedback-rating">
              <span className="feedback-label" id="feedback-rating-label">HOW WAS YOUR EXPERIENCE?</span>
              <div className="rating-stars" role="group" aria-labelledby="feedback-rating-label">
                {[1, 2, 3, 4, 5].map(function (rating) { return <button type="button" key={rating} className={rating <= feedbackRating ? 'rating-star active' : 'rating-star'} onClick={function () { setFeedbackRating(rating) }} aria-label={rating + ' out of 5 stars'} aria-pressed={feedbackRating === rating}>★</button> })}
                <span className="rating-caption">{feedbackRating}/5</span>
              </div>
            </div>
            <label className="feedback-field"><span className="feedback-label">WHAT WOULD YOU LIKE TO SHARE?</span><select value={feedbackType} onChange={function (event) { setFeedbackType(event.target.value) }}><option>Review</option><option>Suggestion</option><option>Bug report</option><option>Feature request</option></select></label>
            <label className="feedback-field"><span className="feedback-label">YOUR REVIEW OR IDEA</span><textarea value={feedbackMessage} onChange={function (event) { setFeedbackMessage(event.target.value); if (event.target.value.trim()) setFeedbackError('') }} rows="5" maxLength="2000" placeholder="What did you like? What felt confusing? What feature should we add next?" required /><span className="feedback-counter">{feedbackMessage.length}/2000</span></label>
            <label className="feedback-field"><span className="feedback-label">NAME <span>(OPTIONAL)</span></span><input value={feedbackName} onChange={function (event) { setFeedbackName(event.target.value) }} maxLength="60" placeholder="Anonymous is totally okay" /></label>
            {feedbackError && <p className="feedback-error" role="alert">{feedbackError}</p>}
            {feedbackStatus === 'success' && <p className="feedback-success" role="status">Thank you for helping Afterglow glow brighter! Your feedback was sent successfully.</p>}
            <button className="primary-button feedback-submit" type="submit" disabled={feedbackStatus === 'sending'}>{feedbackStatus === 'sending' ? 'SENDING FEEDBACK…' : 'SHARE YOUR FEEDBACK'} <span>{feedbackStatus === 'sending' ? '…' : '↗'}</span></button>
            <p className="feedback-privacy">Your feedback is sent through Formspree to the Afterglow feedback inbox. Please don’t include private or sensitive information.</p>
          </form>
        </section>
      </main>
      <footer className="footer"><a href="#top" className="brand"><span className="brand-mark">a.</span><span>AFTERGLOW <small>ANALOG PHOTO CLUB</small></span></a><span>MADE OF MOMENTS, KEPT FOREVER.</span><a href="#top">BACK TO THE TOP ↑</a></footer>
    </div>
  )
}

function dataUrlToImage(src) {
  const image = new Image()
  image.src = src
  return image
}
