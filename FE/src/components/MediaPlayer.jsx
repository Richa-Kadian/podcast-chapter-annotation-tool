import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Search, CheckSquare, FolderOpen, Volume2, Bookmark } from 'lucide-react';
import { api, getToken } from '../api/client';
import { fmtTime } from '../utils/format';
import { getLocalMediaFile, saveLocalMediaFile } from '../utils/localMediaStore';
import { useToast } from '../context/ToastContext';

let ytApiPromise = null;
function loadYouTubeIframeAPI() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') {
        try { prev(); } catch {}
      }
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(script);
  });
  return ytApiPromise;
}

export default function MediaPlayer({
  lecture,
  currentTime,
  onTimeUpdate,
  seekRequest,
  onStartQuiz,
  localMediaUrl,
  onLocalMediaUrlChange
}) {
  const { showToast } = useToast();
  const videoRef = useRef(null);
  const ytContainerRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const relinkInputRef = useRef(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [quizLen, setQuizLen] = useState('5');
  const [loadingLocalMedia, setLoadingLocalMedia] = useState(false);
  const [savingMoment, setSavingMoment] = useState(false);

  const lastFlushAtRef = useRef(null);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const pendingSeekRef = useRef(null);
  const ytReadyRef = useRef(false);

  const isYoutube = lecture.type === 'youtube' && Boolean(lecture.ytId);
  const isRemoteVideo = !isYoutube && Boolean(lecture.mediaUrl);
  const playableUrl = isRemoteVideo ? lecture.mediaUrl : localMediaUrl;
  const duration = Math.max(1, Number(lecture.duration) || 1);

  // Load locally stored file from IndexedDB for local uploads
  useEffect(() => {
    let revokedUrl = null;
    let cancelled = false;

    if (isYoutube || isRemoteVideo) {
      onLocalMediaUrlChange(null);
      return undefined;
    }

    setLoadingLocalMedia(true);
    getLocalMediaFile(lecture.id)
      .then((file) => {
        if (cancelled) return;
        if (file) {
          revokedUrl = URL.createObjectURL(file);
          onLocalMediaUrlChange(revokedUrl);
        } else {
          onLocalMediaUrlChange(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLocalMedia(false);
      });

    return () => {
      cancelled = true;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [lecture.id, isYoutube, isRemoteVideo, onLocalMediaUrlChange]);

  // Mount / destroy YouTube player
  useEffect(() => {
    ytReadyRef.current = false;
    setIsPlaying(false);
    onTimeUpdate(0);

    if (!isYoutube || !lecture.ytId) {
      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.destroy(); } catch {}
        ytPlayerRef.current = null;
      }
      return undefined;
    }

    let cancelled = false;
    loadYouTubeIframeAPI().then(() => {
      if (cancelled || !ytContainerRef.current || !window.YT?.Player) return;
      ytContainerRef.current.innerHTML = '';
      const host = document.createElement('div');
      host.style.width = '100%';
      host.style.height = '100%';
      ytContainerRef.current.appendChild(host);

      ytPlayerRef.current = new window.YT.Player(host, {
        width: '100%',
        height: '100%',
        videoId: lecture.ytId,
        playerVars: { rel: 0, modestbranding: 1, enablejsapi: 1 },
        events: {
          onReady: (e) => {
            ytReadyRef.current = true;
            if (pendingSeekRef.current) {
              const { time, play } = pendingSeekRef.current;
              pendingSeekRef.current = null;
              e.target.seekTo(time, true);
              if (play) {
                e.target.playVideo();
                setIsPlaying(true);
              }
            }
          },
          onStateChange: (e) => {
            if (e.data === window.YT.PlayerState.PLAYING) {
              setIsPlaying(true);
            } else if (e.data === window.YT.PlayerState.PAUSED || e.data === window.YT.PlayerState.ENDED) {
              setIsPlaying(false);
            }
          }
        }
      });
    });

    return () => {
      cancelled = true;
      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.destroy(); } catch {}
        ytPlayerRef.current = null;
      }
    };
  }, [lecture.id, lecture.ytId, isYoutube]);

  // Poll YouTube playback position (or fallback timer if no media attached)
  useEffect(() => {
    if (!isPlaying) return undefined;
    if (!isYoutube && playableUrl) return undefined; // HTML5 <video> emits onTimeUpdate natively

    const timer = setInterval(() => {
      if (isYoutube && ytPlayerRef.current?.getCurrentTime) {
        const pos = ytPlayerRef.current.getCurrentTime();
        if (Number.isFinite(pos)) onTimeUpdate(pos);
      } else {
        onTimeUpdate((prev) => {
          const next = Math.min(duration, prev + 0.5);
          if (next >= duration) setIsPlaying(false);
          return next;
        });
      }
    }, 450);

    return () => clearInterval(timer);
  }, [isPlaying, isYoutube, playableUrl, duration, onTimeUpdate]);

  function performSeek(seconds, autoPlay = false) {
    const clamped = Math.max(0, Math.min(duration, Number(seconds) || 0));
    onTimeUpdate(clamped);

    if (isYoutube) {
      if (ytPlayerRef.current && ytReadyRef.current && ytPlayerRef.current.seekTo) {
        ytPlayerRef.current.seekTo(clamped, true);
        if (autoPlay && ytPlayerRef.current.playVideo) {
          ytPlayerRef.current.playVideo();
          setIsPlaying(true);
        }
      } else {
        pendingSeekRef.current = { time: clamped, play: autoPlay };
      }
    } else if (videoRef.current && playableUrl && videoRef.current.readyState >= 1) {
      videoRef.current.currentTime = clamped;
      if (autoPlay) {
        videoRef.current.play().catch(() => {});
        setIsPlaying(true);
      }
    } else {
      // Media element or local IndexedDB file is still loading; apply on loadedmetadata
      pendingSeekRef.current = { time: clamped, play: autoPlay };
      if (!playableUrl && autoPlay) {
        setIsPlaying(true);
      }
    }
    flushWatchProgress(0, clamped);
  }

  // Flush watch progress periodically while playing, on pause, and on unmount
  const flushWatchProgress = React.useCallback((deltaSeconds = 0, posOverride = null) => {
    if (!lecture?.id || lecture.status !== 'ready' || !getToken()) return;
    const pos = posOverride !== null ? posOverride : currentTimeRef.current;
    if (pos <= 0 && deltaSeconds <= 0) return;
    api.put(`/progress/watch/${lecture.id}`, {
      lastPosition: Math.max(0, Number(pos) || 0),
      secondsDelta: Math.max(0, Number(deltaSeconds) || 0)
    }).catch(() => {});
  }, [lecture?.id, lecture?.status]);

  useEffect(() => {
    if (!isPlaying) {
      if (lastFlushAtRef.current !== null) {
        const elapsed = Math.min(30, Math.max(0, (Date.now() - lastFlushAtRef.current) / 1000));
        lastFlushAtRef.current = null;
        flushWatchProgress(elapsed);
      }
      return undefined;
    }

    lastFlushAtRef.current = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const elapsed = Math.min(30, Math.max(0, (now - (lastFlushAtRef.current || now)) / 1000));
      lastFlushAtRef.current = now;
      flushWatchProgress(elapsed);
    }, 5000);

    return () => {
      clearInterval(timer);
      if (lastFlushAtRef.current !== null) {
        const elapsed = Math.min(30, Math.max(0, (Date.now() - lastFlushAtRef.current) / 1000));
        lastFlushAtRef.current = null;
        flushWatchProgress(elapsed);
      }
    };
  }, [isPlaying, flushWatchProgress]);

  async function handleSaveMoment() {
    if (!lecture?.id || savingMoment) return;
    setSavingMoment(true);
    const ts = Math.max(0, Number(currentTimeRef.current) || 0);
    const label = activeChapter?.title ? `${activeChapter.title}` : 'Saved Moment';
    try {
      await api.post(`/lectures/${lecture.id}/moments`, { time: ts, label });
      showToast(`Saved moment at [${fmtTime(ts)}]`);
    } catch (err) {
      showToast(err.message || 'Could not save moment.', { err: true });
    } finally {
      setSavingMoment(false);
    }
  }

  // Handle external seek requests (transcript click, notes click, quiz review)
  useEffect(() => {
    if (!seekRequest) return;
    performSeek(seekRequest.time, seekRequest.play !== false);
  }, [seekRequest]);

  function togglePlay() {
    if (isPlaying) {
      setIsPlaying(false);
      if (isYoutube && ytPlayerRef.current?.pauseVideo) {
        ytPlayerRef.current.pauseVideo();
      } else if (videoRef.current) {
        videoRef.current.pause();
      }
    } else {
      setIsPlaying(true);
      if (isYoutube && ytPlayerRef.current?.playVideo) {
        ytPlayerRef.current.playVideo();
      } else if (videoRef.current && playableUrl) {
        videoRef.current.play().catch(() => {});
      }
    }
  }

  async function handleRelinkFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    await saveLocalMediaFile(lecture.id, file);
    const url = URL.createObjectURL(file);
    onLocalMediaUrlChange(url);
    showToast('Local media re-linked for playback!');
  }

  const activeChapter = useMemo(() => {
    return (lecture.chapters || []).find(
      (c) => currentTime >= c.startTime && currentTime < c.endTime
    ) || lecture.chapters?.[0];
  }, [lecture.chapters, currentTime]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !Array.isArray(lecture.lines)) return [];
    return lecture.lines.filter((l) => l.text.toLowerCase().includes(q)).slice(0, 6);
  }, [lecture.lines, searchQuery]);

  const progressPct = Math.min(100, Math.max(0, (currentTime / duration) * 100));
  const totalQuestions = lecture.quizQuestions?.length || 0;

  return (
    <div className="card player-card">
      <div className="media-wrap">
        {isYoutube ? (
          <div ref={ytContainerRef} style={{ width: '100%', height: '100%' }} />
        ) : playableUrl ? (
          lecture.type === 'audio' ? (
            <div className="audio-only-stage">
              <Volume2 size={44} color="var(--amber)" />
              <div style={{ fontFamily: 'var(--ff-display)', fontSize: 20 }}>{lecture.title}</div>
              <audio
                ref={videoRef}
                src={playableUrl}
                controls
                style={{ width: '100%', maxWidth: 480, height: 48 }}
                onLoadedMetadata={(e) => {
                  if (pendingSeekRef.current) {
                    const { time, play } = pendingSeekRef.current;
                    pendingSeekRef.current = null;
                    e.currentTarget.currentTime = time;
                    if (play) {
                      e.currentTarget.play().catch(() => {});
                      setIsPlaying(true);
                    }
                  }
                }}
                onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
              />
            </div>
          ) : (
            <video
              ref={videoRef}
              src={playableUrl}
              playsInline
              onLoadedMetadata={(e) => {
                if (pendingSeekRef.current) {
                  const { time, play } = pendingSeekRef.current;
                  pendingSeekRef.current = null;
                  e.currentTarget.currentTime = time;
                  if (play) {
                    e.currentTarget.play().catch(() => {});
                    setIsPlaying(true);
                  }
                }
              }}
              onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
            />
          )
        ) : (
          <div className="audio-only-stage">
            <FolderOpen size={40} color="var(--teal)" />
            <h4 style={{ margin: 0, fontSize: 18 }}>
              {loadingLocalMedia ? 'Loading local media…' : 'Local media stays on your original device'}
            </h4>
            <p style={{ margin: 0, color: 'var(--mist)', fontSize: 13.5, maxWidth: 420 }}>
              Your transcript, chapters, notes, quiz, and flashcards are saved in MongoDB. Re-attach the original file
              here if you want video playback on this device.
            </p>
            <input
              ref={relinkInputRef}
              type="file"
              accept="audio/*,video/*"
              style={{ display: 'none' }}
              onChange={handleRelinkFile}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => relinkInputRef.current?.click()}
            >
              <FolderOpen size={14} /> Re-attach local file
            </button>
          </div>
        )}
      </div>

      {/* Controls & Seekbar */}
      <div className="controls">
        <button
          type="button"
          className="play-btn"
          aria-label={isPlaying ? 'Pause' : 'Play'}
          onClick={togglePlay}
        >
          {isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </button>

        <span className="time-lbl">{fmtTime(currentTime)}</span>

        <div className="seek-wrap">
          <div
            className="seek-track"
            role="slider"
            tabIndex={0}
            aria-label="Seek playback timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            aria-valuetext={`${fmtTime(currentTime)} of ${fmtTime(duration)}`}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              performSeek(pct * duration, false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                performSeek(currentTime + 5, false);
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                performSeek(currentTime - 5, false);
              }
            }}
          >
            <div className="seek-fill" style={{ width: `${progressPct}%` }} />
            {(lecture.chapters || []).map((chap, idx) => (
              <div
                key={`${chap.title}-${idx}`}
                className="chap-mark"
                style={{ left: `${Math.min(100, (chap.startTime / duration) * 100)}%` }}
              />
            ))}
            <div className="seek-head" style={{ left: `${progressPct}%` }} />
          </div>
        </div>

        <span className="time-lbl">{fmtTime(duration)}</span>
      </div>

      {/* Chapter Pills */}
      {lecture.chapters?.length > 0 && (
        <div className="chap-legend" aria-label="Lecture chapters">
          {lecture.chapters.map((chap, idx) => {
            const isAct = activeChapter?.title === chap.title;
            return (
              <button
                key={`${chap.title}-${idx}`}
                type="button"
                className={`chap-pill ${isAct ? 'active' : ''}`}
                onClick={() => performSeek(chap.startTime, true)}
              >
                [{fmtTime(chap.startTime)}] {chap.title}
              </button>
            );
          })}
        </div>
      )}

      <div className="player-sync-status">
        <div className="sync-indicator">
          <span className="sync-dot" />
          <span>GEMINI LECTURE SYNC ACTIVE</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--mist)' }}>
            {activeChapter ? `${activeChapter.title} — ACTIVE` : 'Ready'}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={savingMoment}
            onClick={handleSaveMoment}
            title="Bookmark this exact timestamp to your Profile"
          >
            <Bookmark size={13} /> {savingMoment ? 'Saving…' : `Save Moment (${fmtTime(currentTime)})`}
          </button>
        </div>
      </div>

      {/* Search into playback */}
      <div className="search-row">
        <div style={{ position: 'relative' }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--mist)' }}
          />
          <input
            className="field"
            style={{ paddingLeft: 36 }}
            type="search"
            placeholder="Search the transcript — jump straight to the second it was said…"
            aria-label="Search transcript"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {searchQuery.trim() && (
          <div className="search-results">
            {searchMatches.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--mist)', padding: '6px 4px' }}>
                No matching moments found.
              </div>
            ) : (
              searchMatches.map((m, idx) => (
                <button
                  key={`${m.start}-${idx}`}
                  type="button"
                  className="search-item"
                  onClick={() => {
                    performSeek(m.start, true);
                    setSearchQuery('');
                  }}
                >
                  <span>{m.text}</span>
                  <strong>{fmtTime(m.start)} ↗</strong>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Quiz Trigger */}
      <div className="quiz-cta-container">
        <div className="quiz-len-selector">
          <span className="quiz-len-lbl">Quiz Length:</span>
          {['5', '10', '15', 'all'].map((opt) => (
            <button
              key={opt}
              type="button"
              className={`quiz-len-btn ${quizLen === opt ? 'active' : ''}`}
              onClick={() => setQuizLen(opt)}
            >
              {opt === 'all' ? `All (${totalQuestions})` : `${opt} Qs`}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="btn btn-teal btn-sm"
          disabled={totalQuestions === 0}
          onClick={() => onStartQuiz(quizLen)}
        >
          <CheckSquare size={16} />
          Take Recall Quiz ({totalQuestions > 0 ? `${totalQuestions} available` : 'Unavailable'})
        </button>
      </div>
    </div>
  );
}
