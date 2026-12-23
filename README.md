# Afterglow — Retro Photobooth

A responsive, retro-film inspired digital photobooth built with React and Vite.

## Features
- Live camera preview with permission handling and front/back camera switching where supported
- 3-second countdown and capture flow
- Two-, three-, and four-photo strips, or take 8 photos and pick your favorite 4
- Ten filters, from vintage and golden hour to noir and disposable camera, shown live in the camera view
- Film, Polaroid, kraft-paper, 2×2 grid, Christmas, New Year (strip or 2×2), and no-frame options
- Editable caption
- Download the completed strip as PNG or JPEG
- Moving GIF made in the browser from the last two seconds of each countdown
- Responsive desktop and mobile layouts
- Photos are processed locally in the browser; no photo upload backend

## Requirements
- Node.js 18+ recommended
- A browser with camera support
- Camera access requires HTTPS or localhost

## Run locally
```bash
npm install
npm run dev
```

## Production build
```bash
npm run build
npm run preview
```

## Deploy
Import this repository into Vercel or Netlify. Build command: `npm run build`; output directory: `dist`.

## Privacy
Camera access is requested only after the user clicks the camera button. Captured images stay in browser memory for the current session and are not uploaded to a server.