import { Mp3Encoder } from '@breezystack/lamejs';

const TARGET_SAMPLE_RATE = 16000;
const MP3_BITRATE_KBPS = 32;

export function detectMediaDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const isVideo = file.type.startsWith('video');
    const el = document.createElement(isVideo ? 'video' : 'audio');
    el.preload = 'metadata';

    let settled = false;
    const finish = (seconds) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0);
    };

    el.onloadedmetadata = () => finish(el.duration);
    el.onerror = () => finish(0);
    setTimeout(() => finish(0), 6000);
    el.src = url;
  });
}

function floatTo16BitPcm(float32Array) {
  const pcm = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i += 1) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return pcm;
}

async function encodeMonoMp3(channelData, sampleRate, onProgress) {
  const encoder = new Mp3Encoder(1, sampleRate, MP3_BITRATE_KBPS);
  const pcm = floatTo16BitPcm(channelData);
  const blockSize = 1152 * 16;
  const mp3Chunks = [];

  for (let i = 0; i < pcm.length; i += blockSize) {
    const slice = pcm.subarray(i, i + blockSize);
    const encoded = encoder.encodeBuffer(slice);
    if (encoded.length > 0) {
      mp3Chunks.push(new Uint8Array(encoded));
    }
    if (onProgress && i % (blockSize * 8) === 0) {
      const pct = Math.min(95, 55 + Math.round((i / pcm.length) * 40));
      onProgress(pct, 'Compressing audio for upload…');
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const tail = encoder.flush();
  if (tail.length > 0) {
    mp3Chunks.push(new Uint8Array(tail));
  }

  return new Blob(mp3Chunks, { type: 'audio/mp3' });
}

export async function extractAndCompressAudio(file, { maxDurationSeconds = 3600, onProgress } = {}) {
  onProgress?.(10, 'Inspecting media metadata…');
  const metadataDuration = await detectMediaDuration(file);

  if (metadataDuration > maxDurationSeconds) {
    throw new Error(
      `This recording is ${Math.ceil(metadataDuration / 60)} minutes long, exceeding the ${Math.floor(maxDurationSeconds / 60)}-minute maximum.`
    );
  }

  const baseName = file.name.replace(/\.[^/.]+$/, '') || 'lecture';

  try {
    onProgress?.(22, 'Decoding audio track in browser…');
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API is not supported in this browser.');
    }

    const audioCtx = new AudioCtx();
    let decoded;
    try {
      decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    } finally {
      await audioCtx.close().catch(() => {});
    }

    const realDuration = Math.max(metadataDuration, Math.round(decoded.duration || 0));
    if (realDuration > maxDurationSeconds) {
      throw new Error(
        `This recording is ${Math.ceil(realDuration / 60)} minutes long, exceeding the ${Math.floor(maxDurationSeconds / 60)}-minute maximum.`
      );
    }

    onProgress?.(40, 'Resampling to compact 16 kHz mono audio…');
    const targetFrames = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
    const offlineCtx = new OfflineAudioContext(1, targetFrames, TARGET_SAMPLE_RATE);
    const source = offlineCtx.createBufferSource();
    source.buffer = decoded;
    source.connect(offlineCtx.destination);
    source.start(0);

    const rendered = await offlineCtx.startRendering();
    const monoSamples = rendered.getChannelData(0);

    onProgress?.(55, 'Compressing audio to MP3…');
    const mp3Blob = await encodeMonoMp3(monoSamples, TARGET_SAMPLE_RATE, onProgress);

    onProgress?.(100, 'Audio ready for upload');
    const audioFile = new File([mp3Blob], `${baseName}.mp3`, { type: 'audio/mp3' });

    return {
      audioFile,
      duration: realDuration,
      originalSize: file.size,
      compressedSize: audioFile.size
    };
  } catch (err) {
    // If the user uploaded an audio file whose codec the browser couldn't decode
    // via Web Audio (e.g. certain OGG/M4A variants), upload the audio directly if small enough.
    if (file.type.startsWith('audio/') && file.size <= 25 * 1024 * 1024 && !err.message.includes('exceeding')) {
      onProgress?.(100, 'Prepared audio file for upload');
      return {
        audioFile: file,
        duration: metadataDuration,
        originalSize: file.size,
        compressedSize: file.size
      };
    }
    throw new Error(err.message || 'Could not extract audio from this file. Please try MP4, WebM, MP3, or WAV.');
  }
}
