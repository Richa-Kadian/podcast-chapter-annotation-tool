# Momento — CE2 Backend API

Express 5 + MongoDB + Google Gemini REST API (MVC architecture) for Momento.

## Run Locally

```bash
cd CE2
npm install
cp .env.example .env   # set MONGODB_URI, JWT_SECRET, GEMINI_API_KEY
npm run dev            # starts API on http://localhost:5050
```

## Automated Tests

```bash
cd CE2
npm test
```
