# Momento — Lecture Study Companion

Momento turns a recorded lecture, YouTube link, or direct video URL into a synced transcript, auto-detected chapters, timestamped notes, flashcards, and a server-graded recall quiz where every wrong answer links back to the exact second it was explained.

## Live Deployment

- **Frontend (React + Vite on Render):** https://momento-frontend-psul.onrender.com/
- **Backend API (Express + MongoDB + Gemini on Render):** https://momento-backend-tueo.onrender.com/api/health

---

## Repository Structure

| Folder | Description |
| :--- | :--- |
| [`CE1/`](./CE1) | Original CE1 static HTML, CSS, and vanilla JavaScript app (including the initial profile draft files in `CE1/js/`). |
| [`CE2/`](./CE2) | Node.js + Express 5 + MongoDB REST API (MVC architecture) with Google Gemini (`@google/genai`) transcription & study-kit generation, async job processing, daily quotas, server-side quiz grading, watch progress, saved moments, and automated tests. |
| [`FE/`](./FE) | React 19 + Vite + React Router frontend with Web Audio MP3 compression, IndexedDB local video playback, live job polling, Study Studio, and Profile & Learning Journey page. |

---

## How to Run Each Folder

### 1. `CE1/` (Original Static Version)
Serve the `CE1/` directory with any static server (e.g. VS Code Live Server or `npx serve CE1 -l 5500`) and open `index.html`.

### 2. `CE2/` (Backend API — Port `5050`)
```bash
cd CE2
npm install
cp .env.example .env   # set MONGODB_URI, JWT_SECRET, GEMINI_API_KEY
npm run dev            # or: npm start
npm test               # run automated backend test suite
```

### 3. `FE/` (React Frontend — Port `5173`)
```bash
cd FE
npm install
cp .env.example .env   # optional; defaults to http://localhost:5050/api
npm run dev            # starts Vite dev server
npm run build          # builds production bundle to FE/dist/
```

For full deployment instructions (Render Blueprint in `render.yaml` + MongoDB Atlas), see [`CE2/README.md`](./CE2/README.md) and [`FE/README.md`](./FE/README.md).
