const fs = require('fs/promises');
const { GoogleGenAI, Type } = require('@google/genai');
const { config } = require('../config/env');
const AppError = require('../utils/AppError');

const INLINE_AUDIO_LIMIT_BYTES = 15 * 1024 * 1024;
const DEFAULT_RETRY_DELAYS_MS = [5000, 15000, 30000];

const TRANSCRIPT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Concise, accurate title of the lecture or recording' },
    detectedDurationSeconds: { type: Type.NUMBER, description: 'Total duration of the spoken recording in seconds' },
    language: { type: Type.STRING, description: 'Primary spoken language' },
    lines: {
      type: Type.ARRAY,
      description: 'Ordered timestamped transcript segments covering the entire recording',
      items: {
        type: Type.OBJECT,
        properties: {
          start: { type: Type.NUMBER, description: 'Segment start time in seconds' },
          end: { type: Type.NUMBER, description: 'Segment end time in seconds' },
          speaker: { type: Type.STRING, description: 'Speaker label or name' },
          text: { type: Type.STRING, description: 'Verbatim spoken sentence or segment' },
          keyword: { type: Type.STRING, description: 'Primary 1-3 word concept keyword in this segment' }
        },
        required: ['start', 'end', 'speaker', 'text', 'keyword']
      }
    }
  },
  required: ['title', 'detectedDurationSeconds', 'lines']
};

const STUDY_KIT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    chapters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          startTime: { type: Type.NUMBER },
          endTime: { type: Type.NUMBER },
          keyword: { type: Type.STRING },
          startIndex: { type: Type.INTEGER }
        },
        required: ['title', 'startTime', 'endTime', 'keyword']
      }
    },
    summary: {
      type: Type.OBJECT,
      properties: {
        overview: { type: Type.STRING },
        keyTakeaway: { type: Type.STRING },
        takeaways: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        }
      },
      required: ['overview', 'keyTakeaway', 'takeaways']
    },
    insights: {
      type: Type.OBJECT,
      properties: {
        executiveSummary: { type: Type.STRING },
        difficulty: { type: Type.STRING },
        estimatedStudyMinutes: { type: Type.INTEGER },
        keyConcepts: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        }
      },
      required: ['executiveSummary', 'difficulty', 'estimatedStudyMinutes', 'keyConcepts']
    },
    keyMoments: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          timestamp: { type: Type.NUMBER },
          speaker: { type: Type.STRING },
          quote: { type: Type.STRING },
          significance: { type: Type.STRING }
        },
        required: ['timestamp', 'speaker', 'quote', 'significance']
      }
    },
    recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          topic: { type: Type.STRING },
          type: { type: Type.STRING }
        },
        required: ['title', 'description', 'topic', 'type']
      }
    },
    quizQuestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          },
          correctAnswer: { type: Type.STRING },
          explanation: { type: Type.STRING },
          timestamp: { type: Type.NUMBER },
          chapter: { type: Type.STRING },
          quote: { type: Type.STRING }
        },
        required: ['question', 'options', 'correctAnswer', 'explanation', 'timestamp', 'chapter', 'quote']
      }
    },
    flashcards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          front: { type: Type.STRING },
          back: { type: Type.STRING },
          tag: { type: Type.STRING },
          timestamp: { type: Type.NUMBER }
        },
        required: ['front', 'back', 'tag', 'timestamp']
      }
    }
  },
  required: ['chapters', 'summary', 'insights', 'keyMoments', 'recommendations', 'quizQuestions', 'flashcards']
};

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorStatus(err) {
  if (!err) return null;
  if (typeof err.status === 'number') return err.status;
  if (typeof err.statusCode === 'number') return err.statusCode;
  if (typeof err.code === 'number') return err.code;
  const msg = String(err.message || '');
  if (/\b429\b|RESOURCE_EXHAUSTED|rate limit/i.test(msg)) return 429;
  if (/\b503\b|high demand|overloaded/i.test(msg) || /\bUNAVAILABLE\b/.test(msg)) return 503;
  if (/\b404\b|"code":\s*404|\bNOT_FOUND\b/.test(msg)) return 404;
  if (/\b401\b|\b403\b|API_KEY_INVALID|\bUNAUTHENTICATED\b|\bPERMISSION_DENIED\b/.test(msg)) return 403;
  return null;
}

function isRetryableGeminiError(err) {
  const status = getErrorStatus(err);
  return status === 429 || status === 503;
}

function isModelNotFoundError(err) {
  const status = getErrorStatus(err);
  const msg = String((err && err.message) || '');
  return (
    status === 404 &&
    (/models\//i.test(msg) || /for API version/i.test(msg) || /not supported for generateContent/i.test(msg))
  ) || /models\/[^\s]+ is not found/i.test(msg);
}

function isInvalidApiKeyError(err) {
  const msg = String((err && err.message) || '');
  const status = getErrorStatus(err);
  return (
    /API_KEY_INVALID|API key not valid|invalid api key|UNAUTHENTICATED/i.test(msg) ||
    status === 401 ||
    (status === 403 && /api key|billing|permission_denied.*key/i.test(msg))
  );
}

function isNetworkError(err) {
  const msg = String((err && err.message) || '');
  const code = String((err && err.code) || '');
  return (
    err?.name === 'AbortError' ||
    /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(code) ||
    /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|socket hang up|network/i.test(msg)
  );
}

function parseRetryDelayMs(err) {
  const msg = String((err && err.message) || '');
  const match = msg.match(/retry(?:\s+in|\s*delay)?[:\s]+(\d+(?:\.\d+)?)\s*s/i);
  if (match) {
    return Math.min(45000, Math.ceil(Number(match[1]) * 1000));
  }
  return null;
}

function logRawGeminiError(err, context = {}) {
  const status = getErrorStatus(err);
  console.error('[geminiService] Gemini API error:', {
    model: context.model,
    sourceType: context.sourceType,
    name: err?.name,
    status,
    code: err?.code,
    message: err?.message,
    cause: err?.cause?.message || err?.cause || undefined
  });
}

function mapGeminiError(err, context = {}) {
  if (err instanceof AppError) return err;

  logRawGeminiError(err, context);

  const msg = String((err && err.message) || '');
  const status = getErrorStatus(err);
  const maxMinutes = Math.floor((context.maxDurationSeconds || config.maxVideoDurationSeconds) / 60);

  if (isInvalidApiKeyError(err)) {
    return new AppError(502, 'Gemini API key is invalid or unauthorized. Please check GEMINI_API_KEY in backend/.env.');
  }

  if (isModelNotFoundError(err)) {
    return new AppError(
      502,
      `Gemini model "${context.model || config.geminiModel}" was not found or is unsupported. Check GEMINI_MODEL and GEMINI_FALLBACK_MODEL in backend/.env.`
    );
  }

  if (status === 429) {
    return new AppError(429, 'Gemini API rate limit reached (429). Please wait a moment and retry.');
  }

  if (status === 503) {
    return new AppError(503, 'Gemini AI is temporarily overloaded (503 high demand). Please retry in a moment.');
  }

  if (isNetworkError(err)) {
    return new AppError(502, 'Network failure while contacting Gemini API. Check your internet connection and retry.');
  }

  if (/too long|exceeds.*token|token count|context length|input.*too large/i.test(msg)) {
    return new AppError(400, `This video is too long for Gemini to process (maximum allowed is ${maxMinutes} minutes).`);
  }

  if (
    context.sourceType === 'youtube' &&
    (/private|unavailable|age[- ]restricted|cannot access|sign in to confirm|video.*not found|entity was not found|PERMISSION_DENIED/i.test(msg))
  ) {
    return new AppError(422, 'This YouTube video is private, unavailable, or age-restricted and cannot be accessed.');
  }

  return new AppError(502, `Gemini AI processing failed: ${msg || 'Unknown error'}`);
}

async function withBackoff(fn, {
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  baseDelayMs,
  maxAttempts,
  sleep = defaultSleep,
  context = {}
} = {}) {
  // Support either explicit retryDelaysMs array (e.g. [5000, 15000, 30000]) or baseDelayMs/maxAttempts
  const delays = Array.isArray(retryDelaysMs) && retryDelaysMs.length > 0 && !baseDelayMs
    ? retryDelaysMs
    : Array.from(
        { length: Math.max(0, (maxAttempts || 4) - 1) },
        (_, idx) => (baseDelayMs || 5000) * (2 ** idx)
      );

  const totalAttempts = delays.length + 1;
  let lastError;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isRetryableGeminiError(err) || attempt === totalAttempts) {
        throw mapGeminiError(err, context);
      }
      const parsedDelay = parseRetryDelayMs(err);
      const scheduledDelay = delays[attempt - 1];
      const jitter = Math.floor(Math.random() * 250);
      const delayMs = (parsedDelay !== null ? Math.max(parsedDelay, scheduledDelay) : scheduledDelay) + jitter;
      console.warn(
        `[geminiService] Transient Gemini ${getErrorStatus(err)} on attempt ${attempt}/${totalAttempts} (model=${context.model || 'default'}). Retrying in ${delayMs}ms...`
      );
      await sleep(delayMs);
    }
  }
  throw mapGeminiError(lastError, context);
}

function shouldTryFallback(err) {
  if (!(err instanceof AppError)) return true;
  // Retry with fallback model for 429, 503, or model-not-found (502 with model message)
  if (err.statusCode === 429 || err.statusCode === 503) return true;
  if (err.statusCode === 502 && /model .*was not found|unsupported/i.test(err.message)) return true;
  return false;
}

function extractResponseText(response) {
  if (!response) return '';
  if (typeof response.text === 'string') return response.text;
  if (typeof response.text === 'function') return response.text();
  const parts = response.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    return parts.map((p) => p.text || '').join('');
  }
  return '';
}

function parseJsonStrict(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error('Empty JSON response from Gemini');
  }
  return JSON.parse(cleaned);
}

function clamp(num, min, max) {
  return Math.min(max, Math.max(min, num));
}

function formatSeconds(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function validateTranscriptPayload(payload, { durationHint = 0, maxDurationSeconds = config.maxVideoDurationSeconds } = {}) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Transcript payload must be an object');
  }
  if (!Array.isArray(payload.lines) || payload.lines.length === 0) {
    throw new Error('Transcript must contain at least one spoken line');
  }

  const rawDetected = Number(payload.detectedDurationSeconds);
  const lastRawEnd = Math.max(0, ...payload.lines.map((l) => Number(l?.end) || 0));
  const effectiveDuration = Math.max(
    1,
    Math.round(
      Number.isFinite(rawDetected) && rawDetected > 0
        ? rawDetected
        : (durationHint > 0 ? durationHint : lastRawEnd)
    )
  );

  if (effectiveDuration > maxDurationSeconds) {
    throw new AppError(
      400,
      `Video is too long (${Math.ceil(effectiveDuration / 60)} minutes), exceeding the ${Math.floor(maxDurationSeconds / 60)}-minute maximum.`
    );
  }

  const normalizedLines = [];
  let prevEnd = 0;

  for (const raw of payload.lines) {
    const text = typeof raw?.text === 'string' ? raw.text.trim() : '';
    if (!text) continue;

    let start = Number(raw.start);
    let end = Number(raw.end);
    if (!Number.isFinite(start) || start < 0) start = prevEnd;
    if (start < prevEnd && prevEnd - start < 1.5) start = prevEnd;
    if (!Number.isFinite(end) || end <= start) end = start + 3;

    start = Number(clamp(start, 0, effectiveDuration).toFixed(2));
    end = Number(clamp(end, Math.min(effectiveDuration, start + 0.5), effectiveDuration).toFixed(2));
    if (end <= start) end = Number((start + 0.5).toFixed(2));

    const speaker = (typeof raw.speaker === 'string' && raw.speaker.trim())
      ? raw.speaker.trim().slice(0, 100)
      : 'Speaker';
    const keyword = (typeof raw.keyword === 'string' && raw.keyword.trim())
      ? raw.keyword.trim().slice(0, 100)
      : text.split(/\s+/).slice(0, 2).join(' ').slice(0, 100);

    normalizedLines.push({
      start,
      end,
      speaker,
      text: text.slice(0, 2000),
      keyword
    });
    prevEnd = end;
  }

  if (normalizedLines.length === 0) {
    throw new Error('No valid spoken transcript lines could be parsed');
  }

  const finalDuration = Math.max(effectiveDuration, Math.ceil(normalizedLines[normalizedLines.length - 1].end));
  if (finalDuration > maxDurationSeconds) {
    throw new AppError(
      400,
      `Video is too long — exceeds the ${Math.floor(maxDurationSeconds / 60)}-minute maximum.`
    );
  }

  return {
    title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim().slice(0, 200) : '',
    detectedDurationSeconds: finalDuration,
    language: typeof payload.language === 'string' ? payload.language.trim().slice(0, 60) : 'en',
    lines: normalizedLines
  };
}

function findNearestLineIndex(lines, timeSeconds) {
  if (!lines.length) return 0;
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < lines.length; i += 1) {
    const diff = Math.abs(lines[i].start - timeSeconds);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function validateStudyKit(payload, { duration, lines }) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Study kit payload must be an object');
  }

  const maxDur = Math.max(1, Number(duration) || 1);

  if (!Array.isArray(payload.chapters) || payload.chapters.length === 0) {
    throw new Error('Study kit must include at least one chapter');
  }
  const chapters = payload.chapters
    .map((c, idx) => {
      const title = typeof c?.title === 'string' ? c.title.trim().slice(0, 200) : '';
      if (!title) return null;
      const startTime = clamp(Number(c.startTime) || 0, 0, maxDur);
      const rawEnd = Number(c.endTime);
      const endTime = Number.isFinite(rawEnd) && rawEnd > startTime ? clamp(rawEnd, startTime, maxDur) : maxDur;
      const startIndex = Number.isInteger(c.startIndex) && c.startIndex >= 0 && c.startIndex < lines.length
        ? c.startIndex
        : findNearestLineIndex(lines, startTime);
      return {
        title,
        startTime: Number(startTime.toFixed(2)),
        endTime: Number(endTime.toFixed(2)),
        keyword: (typeof c.keyword === 'string' && c.keyword.trim())
          ? c.keyword.trim().slice(0, 100)
          : title.split(/\s+/)[0] || `chapter-${idx + 1}`,
        startIndex
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.startTime - b.startTime);

  if (chapters.length === 0) {
    throw new Error('Study kit chapters could not be validated');
  }
  for (let i = 0; i < chapters.length; i += 1) {
    chapters[i].endTime = i + 1 < chapters.length ? chapters[i + 1].startTime : maxDur;
  }

  const sum = payload.summary;
  if (!sum || typeof sum.overview !== 'string' || !sum.overview.trim() || !Array.isArray(sum.takeaways) || sum.takeaways.length === 0) {
    throw new Error('Study kit summary must include overview and takeaways');
  }
  const summary = {
    overview: sum.overview.trim().slice(0, 4000),
    keyTakeaway: (typeof sum.keyTakeaway === 'string' && sum.keyTakeaway.trim())
      ? sum.keyTakeaway.trim().slice(0, 1000)
      : sum.takeaways[0].trim().slice(0, 1000),
    takeaways: sum.takeaways
      .map((t) => (typeof t === 'string' ? t.trim().slice(0, 500) : ''))
      .filter(Boolean)
      .slice(0, 10)
  };
  if (summary.takeaways.length === 0) {
    throw new Error('Study kit summary takeaways cannot be empty');
  }

  const ins = payload.insights;
  if (!ins || typeof ins.executiveSummary !== 'string' || !ins.executiveSummary.trim()) {
    throw new Error('Study kit insights must include executiveSummary');
  }
  const insights = {
    executiveSummary: ins.executiveSummary.trim().slice(0, 3000),
    difficulty: ['Beginner', 'Intermediate', 'Advanced'].includes(ins.difficulty) ? ins.difficulty : 'Intermediate',
    estimatedStudyMinutes: Math.max(1, Math.min(240, Math.round(Number(ins.estimatedStudyMinutes) || Math.ceil(maxDur / 60) * 2))),
    keyConcepts: Array.isArray(ins.keyConcepts)
      ? ins.keyConcepts.map((k) => (typeof k === 'string' ? k.trim().slice(0, 120) : '')).filter(Boolean).slice(0, 12)
      : []
  };

  if (!Array.isArray(payload.keyMoments) || payload.keyMoments.length === 0) {
    throw new Error('Study kit must include at least one key moment');
  }
  const keyMoments = payload.keyMoments
    .map((m) => {
      const quote = typeof m?.quote === 'string' ? m.quote.trim().slice(0, 1000) : '';
      const significance = typeof m?.significance === 'string' ? m.significance.trim().slice(0, 1000) : '';
      if (!quote || !significance) return null;
      return {
        timestamp: Number(clamp(Number(m.timestamp) || 0, 0, maxDur).toFixed(2)),
        speaker: (typeof m.speaker === 'string' && m.speaker.trim()) ? m.speaker.trim().slice(0, 100) : 'Speaker',
        quote,
        significance
      };
    })
    .filter(Boolean)
    .slice(0, 10);
  if (keyMoments.length === 0) {
    throw new Error('Study kit key moments could not be validated');
  }

  if (!Array.isArray(payload.recommendations) || payload.recommendations.length === 0) {
    throw new Error('Study kit must include recommendations');
  }
  const recommendations = payload.recommendations
    .map((r) => {
      const title = typeof r?.title === 'string' ? r.title.trim().slice(0, 200) : '';
      const description = typeof r?.description === 'string' ? r.description.trim().slice(0, 600) : '';
      if (!title || !description) return null;
      return {
        title,
        description,
        topic: (typeof r.topic === 'string' && r.topic.trim()) ? r.topic.trim().slice(0, 100) : 'Core Concept',
        type: (typeof r.type === 'string' && r.type.trim()) ? r.type.trim().slice(0, 60) : 'Practice Drill'
      };
    })
    .filter(Boolean)
    .slice(0, 8);
  if (recommendations.length === 0) {
    throw new Error('Study kit recommendations could not be validated');
  }

  if (!Array.isArray(payload.quizQuestions) || payload.quizQuestions.length === 0) {
    throw new Error('Study kit must include quizQuestions');
  }
  const quizQuestions = payload.quizQuestions.map((q, idx) => {
    const question = typeof q?.question === 'string' ? q.question.trim() : '';
    const explanation = typeof q?.explanation === 'string' ? q.explanation.trim() : '';
    const rawOptions = Array.isArray(q?.options)
      ? q.options.map((o) => (typeof o === 'string' ? o.trim() : '')).filter(Boolean)
      : [];
    const uniqueOptions = [...new Set(rawOptions)];
    if (!question || !explanation || uniqueOptions.length !== 4) {
      throw new Error(`Quiz question ${idx + 1} must have text, explanation, and 4 distinct options`);
    }
    const rawCorrect = typeof q?.correctAnswer === 'string' ? q.correctAnswer.trim() : '';
    const matchedOption = uniqueOptions.find((opt) => opt.toLowerCase() === rawCorrect.toLowerCase());
    if (!matchedOption) {
      throw new Error(`Quiz question ${idx + 1} correctAnswer must match one of the 4 options`);
    }
    const ts = clamp(Number(q.timestamp) || 0, 0, maxDur);
    const fallbackChapter = chapters.find((c) => ts >= c.startTime && ts <= c.endTime)?.title || chapters[0].title;
    return {
      id: `q_${idx + 1}`,
      question: question.slice(0, 1000),
      options: uniqueOptions.map((o) => o.slice(0, 300)),
      correctAnswer: matchedOption.slice(0, 300),
      explanation: explanation.slice(0, 1500),
      timestamp: Number(ts.toFixed(2)),
      chapter: (typeof q.chapter === 'string' && q.chapter.trim()) ? q.chapter.trim().slice(0, 200) : fallbackChapter,
      quote: (typeof q.quote === 'string' && q.quote.trim()) ? q.quote.trim().slice(0, 1000) : ''
    };
  });

  if (!Array.isArray(payload.flashcards) || payload.flashcards.length === 0) {
    throw new Error('Study kit must include flashcards');
  }
  const flashcards = payload.flashcards
    .map((f, idx) => {
      const front = typeof f?.front === 'string' ? f.front.trim().slice(0, 500) : '';
      const back = typeof f?.back === 'string' ? f.back.trim().slice(0, 1000) : '';
      if (!front || !back) return null;
      return {
        id: `fc_${idx}`,
        front,
        back,
        tag: (typeof f.tag === 'string' && f.tag.trim()) ? f.tag.trim().slice(0, 80) : 'Concept',
        timestamp: Number(clamp(Number(f.timestamp) || 0, 0, maxDur).toFixed(2))
      };
    })
    .filter(Boolean);
  if (flashcards.length === 0) {
    throw new Error('Study kit flashcards could not be validated');
  }

  return {
    chapters,
    summary,
    insights,
    keyMoments,
    recommendations,
    quizQuestions,
    flashcards
  };
}

function createGeminiService({
  apiKey = config.geminiApiKey,
  model = config.geminiModel,
  fallbackModel = config.geminiFallbackModel,
  client = null,
  sleep = defaultSleep,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  maxDurationSeconds = config.maxVideoDurationSeconds
} = {}) {
  function getClient() {
    if (client) return client;
    if (!apiKey) {
      throw new AppError(503, 'GEMINI_API_KEY is not configured on the server. Add it to backend/.env.');
    }
    // Use v1beta so latest Flash aliases, responseSchema, and YouTube fileData URIs are supported
    return new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
  }

  async function generateWithFallback(ai, buildRequest, context) {
    try {
      return await withBackoff(
        () => ai.models.generateContent(buildRequest(model)),
        { retryDelaysMs, sleep, context: { ...context, model, maxDurationSeconds } }
      );
    } catch (primaryErr) {
      const hasFallback = Boolean(fallbackModel && fallbackModel.trim() && fallbackModel.trim() !== model);
      if (!hasFallback || !shouldTryFallback(primaryErr)) {
        throw primaryErr;
      }
      const nextModel = fallbackModel.trim();
      console.warn(
        `[geminiService] Primary model "${model}" failed (${primaryErr.message}). Falling back to "${nextModel}".`
      );
      return withBackoff(
        () => ai.models.generateContent(buildRequest(nextModel)),
        { retryDelaysMs, sleep, context: { ...context, model: nextModel, maxDurationSeconds } }
      );
    }
  }

  async function waitForFileActive(ai, fileName) {
    let current = await ai.files.get({ name: fileName });
    let attempts = 0;
    while (current.state === 'PROCESSING' && attempts < 30) {
      await sleep(2000);
      current = await ai.files.get({ name: fileName });
      attempts += 1;
    }
    if (current.state === 'FAILED') {
      throw new AppError(422, 'Gemini could not process this audio file.');
    }
    if (current.state === 'PROCESSING') {
      throw new AppError(504, 'Timed out waiting for Gemini to process the uploaded audio.');
    }
    return current;
  }

  async function buildMediaPart(ai, source) {
    if (source.sourceType === 'youtube') {
      return {
        part: { fileData: { fileUri: source.youtubeUrl } },
        cleanup: async () => {}
      };
    }

    const stat = await fs.stat(source.filePath);
    const mimeType = source.mimeType || 'audio/mp3';

    if (stat.size <= INLINE_AUDIO_LIMIT_BYTES) {
      const buffer = await fs.readFile(source.filePath);
      return {
        part: {
          inlineData: {
            data: buffer.toString('base64'),
            mimeType
          }
        },
        cleanup: async () => {}
      };
    }

    const uploaded = await withBackoff(
      () => ai.files.upload({ file: source.filePath, config: { mimeType } }),
      { retryDelaysMs, sleep, context: { ...source, model, maxDurationSeconds } }
    );
    const active = await waitForFileActive(ai, uploaded.name);
    return {
      part: { fileData: { fileUri: active.uri, mimeType: active.mimeType || mimeType } },
      cleanup: async () => {
        try {
          await ai.files.delete({ name: uploaded.name });
        } catch {
          // Best-effort remote cleanup
        }
      }
    };
  }

  async function transcribeMedia(source) {
    const ai = getClient();
    const { part, cleanup } = await buildMediaPart(ai, source);

    const basePrompt = [
      'Listen carefully to the entire lecture/recording and produce an accurate, verbatim timestamped transcript.',
      source.titleHint ? `Context title hint: "${source.titleHint}".` : '',
      source.durationHint ? `Approximate duration: ${Math.round(source.durationHint)} seconds.` : '',
      'Rules:',
      '- Break the speech into natural sentence-level segments (roughly 4 to 15 seconds each).',
      '- Use accurate timestamps in seconds (start < end, monotonically increasing).',
      '- Identify distinct speakers consistently (e.g., "Lecturer", "Speaker 1", or the speaker\'s actual name if mentioned).',
      '- For each line, set keyword to the main 1-3 word concept or term discussed in that line.',
      '- Return JSON strictly matching the schema.'
    ].filter(Boolean).join('\n');

    try {
      let lastValidationErr = null;
      for (let parseAttempt = 1; parseAttempt <= 2; parseAttempt += 1) {
        const promptText = parseAttempt === 1
          ? basePrompt
          : `${basePrompt}\n\nPrevious output failed validation (${lastValidationErr.message}). Return ONLY valid JSON matching the schema.`;

        const response = await generateWithFallback(
          ai,
          (activeModel) => ({
            model: activeModel,
            contents: [{ role: 'user', parts: [part, { text: promptText }] }],
            config: {
              responseMimeType: 'application/json',
              responseSchema: TRANSCRIPT_RESPONSE_SCHEMA,
              temperature: 0.1
            }
          }),
          source
        );

        try {
          const parsed = parseJsonStrict(extractResponseText(response));
          return validateTranscriptPayload(parsed, {
            durationHint: source.durationHint || 0,
            maxDurationSeconds
          });
        } catch (err) {
          if (err instanceof AppError) throw err;
          lastValidationErr = err;
          if (parseAttempt === 2) {
            throw new AppError(502, `AI returned an invalid transcript format: ${err.message}`);
          }
        }
      }
    } finally {
      await cleanup();
    }
  }

  async function generateStudyKit({ title, duration, lines }) {
    const ai = getClient();
    const formattedTranscript = lines
      .map((l, idx) => `#${idx} [${formatSeconds(l.start)} - ${formatSeconds(l.end)}] (${l.start}s) ${l.speaker}: ${l.text}`)
      .join('\n');

    const questionTarget = Math.min(15, Math.max(5, Math.ceil(lines.length / 4)));
    const flashcardTarget = Math.min(18, Math.max(6, Math.ceil(lines.length / 3)));

    const basePrompt = [
      `Analyze this lecture transcript for "${title}" (total duration: ${Math.round(duration)} seconds) and build a complete study companion kit.`,
      '',
      'Requirements:',
      '1. chapters: Segment the lecture into 3 to 10 logical topic chapters covering 0 to the end of the lecture. Each chapter must have title, startTime (seconds), endTime (seconds), keyword, and startIndex (0-based transcript line index).',
      '2. summary: Provide overview (2-3 rich paragraphs), keyTakeaway (one punchy sentence), and takeaways (4-7 concise bullet points grounded strictly in the transcript).',
      '3. insights: Provide executiveSummary, difficulty ("Beginner", "Intermediate", or "Advanced"), estimatedStudyMinutes (integer), and keyConcepts (4-10 core concepts).',
      '4. keyMoments: Pick 4-7 pivotal moments with exact timestamp (seconds), speaker, verbatim quote, and why it matters (significance).',
      '5. recommendations: Provide 3-6 actionable next study drills/steps based directly on the lecture content, with title, description, topic, and type.',
      `6. quizQuestions: Create ${questionTarget} high-quality conceptual and recall multiple-choice questions grounded strictly in the lecture. Each MUST have:`,
      '   - question: clear, specific question (no empty blanks without context)',
      '   - options: EXACTLY 4 distinct plausible answer choices',
      '   - correctAnswer: MUST match one of the 4 options verbatim',
      '   - explanation: concise explanation citing what the speaker explained',
      '   - timestamp: exact second in the lecture where this is explained',
      '   - chapter: matching chapter title',
      '   - quote: exact supporting quote from the transcript',
      `7. flashcards: Create ${flashcardTarget} study flashcards with front (concept/question), back (concise explanation/definition from the lecture), tag, and timestamp (seconds).`,
      '',
      'Transcript:',
      formattedTranscript
    ].join('\n');

    let lastValidationErr = null;
    for (let parseAttempt = 1; parseAttempt <= 2; parseAttempt += 1) {
      const promptText = parseAttempt === 1
        ? basePrompt
        : `${basePrompt}\n\nIMPORTANT CORRECTION: Your previous JSON failed schema validation (${lastValidationErr.message}). Ensure every quiz question has EXACTLY 4 unique options and correctAnswer matches one of them verbatim, and all required fields are populated.`;

      const response = await generateWithFallback(
        ai,
        (activeModel) => ({
          model: activeModel,
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          config: {
            responseMimeType: 'application/json',
            responseSchema: STUDY_KIT_RESPONSE_SCHEMA,
            temperature: 0.2
          }
        }),
        { sourceType: 'study_kit' }
      );

      try {
        const parsed = parseJsonStrict(extractResponseText(response));
        return validateStudyKit(parsed, { duration, lines });
      } catch (err) {
        if (err instanceof AppError) throw err;
        lastValidationErr = err;
        if (parseAttempt === 2) {
          throw new AppError(502, `AI returned invalid study kit data after retry: ${err.message}`);
        }
      }
    }
  }

  return {
    transcribeMedia,
    generateStudyKit,
    validateTranscriptPayload,
    validateStudyKit
  };
}

const defaultService = createGeminiService();

module.exports = {
  createGeminiService,
  transcribeMedia: (...args) => defaultService.transcribeMedia(...args),
  generateStudyKit: (...args) => defaultService.generateStudyKit(...args),
  validateTranscriptPayload,
  validateStudyKit,
  withBackoff,
  mapGeminiError,
  DEFAULT_RETRY_DELAYS_MS,
  TRANSCRIPT_RESPONSE_SCHEMA,
  STUDY_KIT_RESPONSE_SCHEMA
};
