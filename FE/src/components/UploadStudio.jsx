import React, { useEffect, useRef, useState } from 'react';
import { Link2, Upload, X, AlertCircle } from 'lucide-react';
import { api } from '../api/client';
import { extractAndCompressAudio } from '../utils/audioExtractor';
import { extractYouTubeId } from '../utils/format';
import { saveLocalMediaFile } from '../utils/localMediaStore';
import { useToast } from '../context/ToastContext';

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // local file limit before client audio extraction

export default function UploadStudio({ quota, onJobCreated }) {
  const { showToast } = useToast();
  const [tab, setTab] = useState('upload');

  // Upload state
  const [selectedFile, setSelectedFile] = useState(null);
  const [customTitle, setCustomTitle] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ pct: 0, label: '' });
  const fileInputRef = useRef(null);

  // Link state
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkError, setLinkError] = useState('');
  const [submittingLink, setSubmittingLink] = useState(false);
  const [ytPreview, setYtPreview] = useState(null);

  const maxDurationSeconds = quota?.maxVideoDurationSeconds || 3600;
  const quotaExhausted = quota && quota.remaining <= 0;

  useEffect(() => {
    const ytId = extractYouTubeId(linkUrl);
    if (!ytId) {
      setYtPreview(null);
      return;
    }

    let cancelled = false;
    setYtPreview({ ytId, thumb: `https://img.youtube.com/vi/${ytId}/mqdefault.jpg`, title: 'Loading title…' });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}&format=json`, {
      signal: controller.signal
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) {
          setYtPreview({
            ytId,
            thumb: `https://img.youtube.com/vi/${ytId}/mqdefault.jpg`,
            title: data?.title || 'YouTube Video'
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setYtPreview({
            ytId,
            thumb: `https://img.youtube.com/vi/${ytId}/mqdefault.jpg`,
            title: 'YouTube Video'
          });
        }
      })
      .finally(() => clearTimeout(timer));

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [linkUrl]);

  function handleChooseFile(file) {
    if (!file) return;
    if (!file.type.startsWith('audio/') && !file.type.startsWith('video/')) {
      setSelectedFile(null);
      setUploadError('Please choose a valid audio or video file (MP4, WebM, MP3, WAV, M4A).');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setSelectedFile(null);
      setUploadError('File exceeds 500 MB. Please select a smaller recording.');
      return;
    }
    setUploadError('');
    setSelectedFile(file);
    if (!customTitle.trim()) {
      setCustomTitle(file.name.replace(/\.[^/.]+$/, ''));
    }
  }

  async function handleUploadSubmit(e) {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError('Please choose an audio or video file before continuing.');
      return;
    }
    if (quotaExhausted) {
      setUploadError(`Daily AI processing limit (${quota.limit}) reached. Please try again tomorrow.`);
      return;
    }

    setUploadError('');
    setUploading(true);
    setUploadProgress({ pct: 5, label: 'Preparing local media…' });

    try {
      const { audioFile, duration, originalSize, compressedSize } = await extractAndCompressAudio(selectedFile, {
        maxDurationSeconds,
        onProgress: (pct, label) => setUploadProgress({ pct: Math.min(80, Math.round(pct * 0.8)), label })
      });

      setUploadProgress({
        pct: 86,
        label: `Uploading compressed audio (${(compressedSize / 1024 / 1024).toFixed(1)} MB from ${(originalSize / 1024 / 1024).toFixed(1)} MB)…`
      });

      const formData = new FormData();
      formData.append('audio', audioFile);
      formData.append('title', (customTitle.trim() || selectedFile.name.replace(/\.[^/.]+$/, '')).slice(0, 200));
      formData.append('type', selectedFile.type.startsWith('audio/') ? 'audio' : 'video');
      formData.append('duration', String(duration || 0));
      formData.append('genre', 'Lecture Study');

      const result = await api.upload('/lectures/upload', formData);
      const createdLecture = result.lecture || result;

      // Save the original video/audio locally in IndexedDB so playback stays on device
      await saveLocalMediaFile(createdLecture.id, selectedFile);

      setUploadProgress({ pct: 100, label: 'Queued for Gemini transcription…' });
      setSelectedFile(null);
      setCustomTitle('');
      if (fileInputRef.current) fileInputRef.current.value = '';

      showToast(`Processing "${createdLecture.title}" with Gemini AI…`);
      onJobCreated?.(createdLecture, result.quota);
    } catch (err) {
      setUploadError(err.message || 'Failed to extract audio or start processing.');
      showToast(err.message || 'Upload failed.', { err: true });
    } finally {
      setUploading(false);
    }
  }

  async function handleLinkSubmit(e) {
    e.preventDefault();
    const clean = linkUrl.trim();
    if (!clean) {
      setLinkError('Please enter a YouTube URL or direct video link.');
      return;
    }
    let parsed;
    try {
      parsed = new URL(clean);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
    } catch {
      setLinkError('Please enter a valid http:// or https:// URL.');
      return;
    }

    if (quotaExhausted) {
      setLinkError(`Daily AI processing limit (${quota.limit}) reached. Please try again tomorrow.`);
      return;
    }

    setLinkError('');
    setSubmittingLink(true);

    try {
      const resolvedTitle = linkTitle.trim() || (ytPreview?.title && ytPreview.title !== 'Loading title…' ? ytPreview.title : '');
      const result = await api.post('/lectures/from-link', {
        url: clean,
        title: resolvedTitle || undefined,
        genre: 'Online Lecture'
      });
      const createdLecture = result.lecture || result;

      setLinkUrl('');
      setLinkTitle('');
      setYtPreview(null);
      showToast(`Processing "${createdLecture.title}" with Gemini AI…`);
      onJobCreated?.(createdLecture, result.quota);
    } catch (err) {
      setLinkError(err.message || 'Could not process this URL.');
      showToast(err.message || 'Could not process URL.', { err: true });
    } finally {
      setSubmittingLink(false);
    }
  }

  return (
    <section className="card" style={{ padding: 26 }} aria-label="New study session">
      <div className="input-tabs" role="tablist" aria-label="Media source">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'upload'}
          className={`input-tab ${tab === 'upload' ? 'active' : ''}`}
          onClick={() => setTab('upload')}
        >
          <Upload size={16} /> Upload File
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'link'}
          className={`input-tab ${tab === 'link' ? 'active' : ''}`}
          onClick={() => setTab('link')}
        >
          <Link2 size={16} /> Paste YouTube or Video Link
        </button>
      </div>

      {tab === 'upload' ? (
        <form onSubmit={handleUploadSubmit} noValidate>
          <label
            className={`dropzone ${dragOver ? 'dragover' : ''} ${uploadError ? 'invalid' : ''}`}
            htmlFor="lectureFileInput"
            tabIndex={0}
            onDragEnter={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={(e) => { e.preventDefault(); setDragOver(false); }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.[0]) handleChooseFile(e.dataTransfer.files[0]);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
          >
            <Upload size={38} color="var(--teal)" />
            <h3>Drop a recording here, or click to choose a file</h3>
            <p>
              MP4, WebM, MP3, WAV or M4A (max {Math.floor(maxDurationSeconds / 60)} min). Audio is compressed in your
              browser before upload; the video stays on your device for instant playback.
            </p>
            <input
              ref={fileInputRef}
              id="lectureFileInput"
              type="file"
              accept="audio/*,video/*"
              style={{ display: 'none' }}
              onChange={(e) => handleChooseFile(e.target.files?.[0])}
            />
          </label>

          {selectedFile && (
            <div className="file-chip">
              <span>
                <strong>{selectedFile.name}</strong> ({(selectedFile.size / 1024 / 1024).toFixed(1)} MB)
              </span>
              <button
                type="button"
                aria-label="Remove selected file"
                onClick={() => {
                  setSelectedFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
              >
                <X size={15} />
              </button>
            </div>
          )}

          {uploadError && (
            <div className="err-text" role="alert">
              <AlertCircle size={15} />
              <span>{uploadError}</span>
            </div>
          )}

          <div className="field-row">
            <label className="field-label" htmlFor="uploadLectureTitle">
              Lecture title (optional)
            </label>
            <input
              id="uploadLectureTitle"
              className="field"
              type="text"
              maxLength={200}
              placeholder="e.g. Week 4 — Neural Network Backpropagation"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
            />
          </div>

          <div style={{ marginTop: 20, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-amber" disabled={uploading || quotaExhausted}>
              {uploading ? 'Extracting & Uploading…' : 'Transcribe & Build Study Kit'}
            </button>
            {quotaExhausted && (
              <span style={{ fontSize: 12.5, color: 'var(--danger)' }}>
                Daily limit reached ({quota.used}/{quota.limit})
              </span>
            )}
          </div>

          {uploading && (
            <div className="process-bar" aria-live="polite">
              <div className="pbar-track">
                <div className="pbar-fill" style={{ width: `${uploadProgress.pct}%` }} />
              </div>
              <div className="pbar-label">{uploadProgress.label}</div>
            </div>
          )}
        </form>
      ) : (
        <form onSubmit={handleLinkSubmit} noValidate>
          <div className="field-row" style={{ marginTop: 0 }}>
            <label className="field-label" htmlFor="lectureLinkInput">
              YouTube URL or direct video/audio link
            </label>
            <input
              id="lectureLinkInput"
              className={`field ${linkError ? 'invalid' : ''}`}
              type="url"
              placeholder="https://www.youtube.com/watch?v=... or https://example.com/lecture.mp4"
              value={linkUrl}
              onChange={(e) => {
                setLinkUrl(e.target.value);
                if (linkError) setLinkError('');
              }}
            />
            {linkError && (
              <div className="err-text" role="alert">
                <AlertCircle size={15} />
                <span>{linkError}</span>
              </div>
            )}
          </div>

          {ytPreview && (
            <div style={{ marginTop: 14, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
              <img
                src={ytPreview.thumb}
                alt="YouTube video thumbnail"
                style={{ width: 180, borderRadius: 8, border: '1px solid var(--line)' }}
              />
              <div>
                <div className="summary-badge">YouTube Detected</div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{ytPreview.title}</div>
                <div style={{ fontSize: 12, color: 'var(--mist)', marginTop: 4 }}>
                  Public YouTube URLs are analyzed directly by Google Gemini.
                </div>
              </div>
            </div>
          )}

          <div className="field-row">
            <label className="field-label" htmlFor="linkLectureTitle">
              Custom title (optional)
            </label>
            <input
              id="linkLectureTitle"
              className="field"
              type="text"
              maxLength={200}
              placeholder="Auto-detected from video metadata if left blank"
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
            />
          </div>

          <div style={{ marginTop: 20, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-amber" disabled={submittingLink || quotaExhausted}>
              {submittingLink ? 'Submitting to Gemini…' : 'Build Study Session from Link'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
