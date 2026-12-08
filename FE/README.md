# Momento — Frontend (React + Vite + React Router)

Momento's frontend is a single-page React application built with Vite and React Router, styled in Momento's Obsidian dark editorial theme and connected end-to-end to the Express + MongoDB + Google Gemini backend in `../CE2`.

## Key Features

- **Client-side audio extraction & compression** (`src/utils/audioExtractor.js`): Uses Web Audio API (`AudioContext` + `OfflineAudioContext`) and `@breezystack/lamejs` to downsample uploaded video/audio files to compact 16 kHz mono MP3 before uploading, while caching the original video file locally in IndexedDB (`src/utils/localMediaStore.js`) for instant on-device playback.
- **YouTube & direct video links**: Previews YouTube metadata via oEmbed and submits links to the asynchronous backend pipeline.
- **Async job polling**: Polls `GET /api/lectures/:id/status`, displays real-time pipeline stages, and provides a one-click **Retry** action if a job fails.
- **Interactive Study Workspace**: O(log n) binary-search synced transcript, chapter seekbar & pills, keyword search-into-playback, saved Gemini AI summary with Markdown copy/export, AI insights & pivotal moments, 3D flashcards persisted to MongoDB, timestamped notes with inline edit & Markdown export, and server-graded quizzes with inline "review the moment" video playback.

## Run Locally

```bash
cd FE
npm install
cp .env.example .env   # optional; defaults to http://localhost:5050/api on localhost
npm run dev            # starts Vite dev server on http://localhost:5173
```

## Production Build

```bash
cd FE
npm run build          # outputs static assets to dist/
```

When deploying on Render (or Netlify/Vercel), set `VITE_API_URL=https://<your-backend>.onrender.com/api` and ensure SPA rewrites (`/* -> /index.html`, configured in `public/_redirects` and `render.yaml`) are active.
