const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const net = require('net');
const dns = require('dns').promises;
const { execFile } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { config } = require('../config/env');
const AppError = require('../utils/AppError');

let ffmpegStaticPath = null;
try {
  // eslint-disable-next-line global-require
  ffmpegStaticPath = require('ffmpeg-static');
} catch {
  ffmpegStaticPath = null;
}

const TEMP_DIR = path.join(os.tmpdir(), 'momento-media');

async function ensureTempDir() {
  await fsp.mkdir(TEMP_DIR, { recursive: true });
  return TEMP_DIR;
}

function getFfmpegPath() {
  if (ffmpegStaticPath && fs.existsSync(ffmpegStaticPath)) {
    return ffmpegStaticPath;
  }
  return 'ffmpeg';
}

function extractYouTubeId(rawUrl) {
  const YT_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;
  try {
    const u = new URL(String(rawUrl || '').trim());
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    let candidate = null;
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (u.searchParams.get('v')) {
        candidate = u.searchParams.get('v');
      } else {
        const parts = u.pathname.split('/').filter(Boolean);
        if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
          candidate = parts[1];
        }
      }
    } else if (host === 'youtu.be') {
      candidate = u.pathname.split('/').filter(Boolean)[0] || null;
    }
    return candidate && YT_ID_RE.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function normalizeYouTubeUrl(ytId) {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(ytId)}`;
}

function isPrivateIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl, { allowPrivate = false } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new AppError(400, 'Please enter a valid http:// or https:// URL');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError(400, 'URL must start with http:// or https://');
  }

  if (allowPrivate) return parsed;

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new AppError(400, 'Private or local network URLs are not allowed');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new AppError(400, 'Private IP addresses are not allowed');
    }
    return parsed;
  }

  try {
    const addresses = await dns.lookup(host, { all: true });
    if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) {
      throw new AppError(400, 'URL resolves to a restricted network address');
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(400, `Could not resolve host "${host}"`);
  }

  return parsed;
}

async function fetchYouTubeMetadata(ytId, { fetchFn = fetch } = {}) {
  const canonicalUrl = normalizeYouTubeUrl(ytId);
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetchFn(oembedUrl, { signal: controller.signal }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      // oEmbed can return 401/403 when embedding is disabled or on transient blocks even
      // when the video is public. Never fail the pipeline here — let Gemini inspect the URL.
      console.warn(`[mediaService] YouTube oEmbed returned HTTP ${res.status} for ${ytId}; continuing to Gemini.`);
      return { title: '', authorName: '' };
    }
    const data = await res.json();
    return {
      title: typeof data.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 200) : '',
      authorName: typeof data.author_name === 'string' ? data.author_name.trim() : ''
    };
  } catch (err) {
    console.warn(`[mediaService] YouTube oEmbed lookup failed for ${ytId}:`, err?.message || err);
    return { title: '', authorName: '' };
  }
}

function parseDurationFromFfmpegStderr(stderr) {
  const match = String(stderr || '').match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!match) return 0;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  return Math.round(hours * 3600 + minutes * 60 + seconds);
}

function probeMediaDuration(filePath, { ffmpegPath = getFfmpegPath() } = {}) {
  return new Promise((resolve) => {
    execFile(ffmpegPath, ['-i', filePath], { timeout: 20000 }, (_err, _stdout, stderr) => {
      resolve(parseDurationFromFfmpegStderr(stderr));
    });
  });
}

function extractAudioWithFfmpeg(inputPath, outputPath, { ffmpegPath = getFfmpegPath() } = {}) {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-i', inputPath,
      '-vn',
      '-ac', '1',
      '-ar', '16000',
      '-b:a', '32k',
      '-f', 'mp3',
      outputPath
    ];
    execFile(ffmpegPath, args, { timeout: 180000, maxBuffer: 1024 * 1024 * 4 }, (err, _stdout, stderr) => {
      if (err) {
        return reject(new AppError(422, `Could not extract audio from this media file (${err.message || stderr || 'ffmpeg error'}).`));
      }
      return resolve({ outputPath, duration: parseDurationFromFfmpegStderr(stderr) });
    });
  });
}

async function downloadAndExtractAudio(url, {
  fetchFn = fetch,
  allowPrivate = false,
  maxBytes = config.maxDirectVideoDownloadMb * 1024 * 1024,
  maxDurationSeconds = config.maxVideoDurationSeconds,
  ffmpegPath = getFfmpegPath()
} = {}) {
  const parsedUrl = await assertPublicHttpUrl(url, { allowPrivate });
  await ensureTempDir();

  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const extMatch = parsedUrl.pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
  const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '.mp4';
  const rawPath = path.join(TEMP_DIR, `download_${stamp}${ext}`);
  const audioPath = path.join(TEMP_DIR, `audio_${stamp}.mp3`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);

  try {
    const res = await fetchFn(parsedUrl.toString(), { signal: controller.signal, redirect: 'follow' });
    if (!res.ok || !res.body) {
      throw new AppError(422, `Could not download video from URL (HTTP ${res.status}).`);
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > maxBytes) {
      throw new AppError(400, `Remote media file exceeds the ${config.maxDirectVideoDownloadMb}MB download limit.`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.startsWith('video/') && !contentType.startsWith('audio/') && !contentType.includes('octet-stream')) {
      throw new AppError(400, `URL did not return a video or audio stream (received ${contentType}).`);
    }

    let downloadedBytes = 0;
    const bodyStream = typeof res.body.getReader === 'function'
      ? Readable.fromWeb(res.body)
      : res.body;

    bodyStream.on('data', (chunk) => {
      downloadedBytes += chunk.length;
      if (downloadedBytes > maxBytes) {
        bodyStream.destroy(new AppError(400, `Remote media file exceeds the ${config.maxDirectVideoDownloadMb}MB download limit.`));
      }
    });

    await pipeline(bodyStream, fs.createWriteStream(rawPath));

    const probedDuration = await probeMediaDuration(rawPath, { ffmpegPath });
    if (probedDuration > maxDurationSeconds) {
      throw new AppError(
        400,
        `Video is ${Math.ceil(probedDuration / 60)} minutes long, exceeding the ${Math.floor(maxDurationSeconds / 60)}-minute maximum.`
      );
    }

    const { duration: extractedDuration } = await extractAudioWithFfmpeg(rawPath, audioPath, { ffmpegPath });
    const finalDuration = probedDuration || extractedDuration;
    if (finalDuration > maxDurationSeconds) {
      throw new AppError(
        400,
        `Video exceeds the ${Math.floor(maxDurationSeconds / 60)}-minute maximum.`
      );
    }

    return {
      audioPath,
      mimeType: 'audio/mp3',
      duration: finalDuration
    };
  } catch (err) {
    await safeUnlink(audioPath);
    if (err instanceof AppError) throw err;
    if (err.name === 'AbortError') {
      throw new AppError(504, 'Network timeout while downloading the video URL. Please verify the link is reachable and try again.');
    }
    if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(String(err.message || ''))) {
      throw new AppError(502, `Network failure while downloading media from URL: ${err.message}`);
    }
    throw new AppError(422, `Failed to fetch or extract audio from URL: ${err.message}`);
  } finally {
    clearTimeout(timeout);
    await safeUnlink(rawPath);
  }
}

async function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    await fsp.unlink(filePath);
  } catch {
    // Ignore missing temp files
  }
}

module.exports = {
  TEMP_DIR,
  ensureTempDir,
  getFfmpegPath,
  extractYouTubeId,
  normalizeYouTubeUrl,
  assertPublicHttpUrl,
  fetchYouTubeMetadata,
  probeMediaDuration,
  extractAudioWithFfmpeg,
  downloadAndExtractAudio,
  parseDurationFromFfmpegStderr,
  safeUnlink
};
