import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Flame, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import { fmtTime } from '../utils/format';
import { deleteLocalMediaFile } from '../utils/localMediaStore';
import { useToast } from '../context/ToastContext';
import UploadStudio from '../components/UploadStudio';
import ProcessingStatusCard from '../components/ProcessingStatusCard';
import LibraryGrid from '../components/LibraryGrid';
import AccountInspector from '../components/AccountInspector';
import MediaPlayer from '../components/MediaPlayer';
import TranscriptPanel from '../components/TranscriptPanel';
import SummaryPanel from '../components/SummaryPanel';
import InsightsPanel from '../components/InsightsPanel';
import FlashcardsPanel from '../components/FlashcardsPanel';
import NotesPanel from '../components/NotesPanel';
import RecommendationsSection from '../components/RecommendationsSection';
import QuizModal from '../components/QuizModal';

const WORKSPACE_TABS = [
  { id: 'transcript', label: 'Transcript' },
  { id: 'summary', label: 'AI Summary' },
  { id: 'insights', label: 'AI Insights' },
  { id: 'flashcards', label: 'Flashcards' },
  { id: 'notes', label: 'Notes' }
];

export default function AppPage() {
  const { lectureId: routeLectureId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const workspaceRef = useRef(null);

  const [lectures, setLectures] = useState([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [libraryError, setLibraryError] = useState('');

  const [streak, setStreak] = useState({ current: 0, best: 0, lastDate: null });
  const [quota, setQuota] = useState(null);

  const [watchedJob, setWatchedJob] = useState(null);
  const [retryingJob, setRetryingJob] = useState(false);

  const [activeLecture, setActiveLecture] = useState(null);
  const [loadingActiveLecture, setLoadingActiveLecture] = useState(false);
  const [activeTab, setActiveTab] = useState('transcript');
  const [currentTime, setCurrentTime] = useState(0);
  const [seekRequest, setSeekRequest] = useState(null);
  const [localMediaUrl, setLocalMediaUrl] = useState(null);
  const [quizModalLen, setQuizModalLen] = useState(null);

  const loadAccountState = useCallback(async () => {
    setLoadingLibrary(true);
    setLibraryError('');
    try {
      const [list, progressData, quotaData] = await Promise.all([
        api.get('/lectures'),
        api.get('/progress'),
        api.get('/lectures/quota')
      ]);
      const items = Array.isArray(list) ? list : [];
      setLectures(items);
      if (progressData?.streak) setStreak(progressData.streak);
      if (quotaData) setQuota(quotaData);

      const processingItem = items.find((l) => l.status === 'processing');
      if (processingItem) {
        setWatchedJob(processingItem);
      }
    } catch (err) {
      setLibraryError(err.message || 'Failed to load your study library.');
    } finally {
      setLoadingLibrary(false);
    }
  }, []);

  useEffect(() => {
    loadAccountState();
  }, [loadAccountState]);

  // Listen for footer account reset
  useEffect(() => {
    function onReset() {
      setLectures([]);
      setWatchedJob(null);
      setActiveLecture(null);
      setStreak({ current: 0, best: 0, lastDate: null });
      loadAccountState();
    }
    window.addEventListener('momento:account-reset', onReset);
    return () => window.removeEventListener('momento:account-reset', onReset);
  }, [loadAccountState]);

  const openReadyLecture = useCallback(async (lectureSummary) => {
    setLoadingActiveLecture(true);
    try {
      const full = await api.get(`/lectures/${lectureSummary.id}`);
      setActiveLecture(full);
      setCurrentTime(0);
      setActiveTab('transcript');
      setLectures((prev) => prev.map((l) => (l.id === full.id ? { ...l, ...full } : l)));
      if (routeLectureId !== full.id) {
        navigate(`/app/${full.id}`, { replace: true });
      }
      const startParam = Number(searchParams.get('t'));
      if (Number.isFinite(startParam) && startParam > 0) {
        setTimeout(() => {
          setSeekRequest({ time: startParam, play: true, seq: Date.now() + Math.random() });
          setSearchParams({}, { replace: true });
        }, 200);
      }
      setTimeout(() => {
        workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch (err) {
      showToast(`Couldn't open lecture: ${err.message}`, { err: true });
    } finally {
      setLoadingActiveLecture(false);
    }
  }, [navigate, routeLectureId, searchParams, setSearchParams, showToast]);

  // Deep link /app/:lectureId
  useEffect(() => {
    if (!routeLectureId || loadingLibrary) return;
    if (activeLecture?.id === routeLectureId) return;

    const match = lectures.find((l) => l.id === routeLectureId);
    if (match?.status === 'processing' || match?.status === 'failed') {
      setWatchedJob(match);
      return;
    }

    openReadyLecture({ id: routeLectureId });
  }, [routeLectureId, loadingLibrary, lectures, activeLecture?.id, openReadyLecture]);

  // Poll watched processing job until ready or failed
  useEffect(() => {
    if (!watchedJob || watchedJob.status !== 'processing') return undefined;

    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const statusDoc = await api.get(`/lectures/${watchedJob.id}/status`);
        if (cancelled) return;

        setWatchedJob(statusDoc);
        if (statusDoc.status !== 'ready') {
          setLectures((prev) =>
            prev.map((item) => (item.id === statusDoc.id ? { ...item, ...statusDoc } : item))
          );
        }

        if (statusDoc.status === 'ready') {
          clearInterval(timer);
          showToast(`"${statusDoc.title}" is ready!`);
          const full = await api.get(`/lectures/${statusDoc.id}`);
          if (!cancelled) {
            setActiveLecture(full);
            setWatchedJob(null);
            setLectures((prev) => prev.map((item) => (item.id === full.id ? full : item)));
            navigate(`/app/${full.id}`, { replace: true });
            api.get('/lectures/quota').then(setQuota).catch(() => {});
          }
        } else if (statusDoc.status === 'failed') {
          clearInterval(timer);
          showToast(statusDoc.errorMessage || 'Lecture processing failed.', { err: true });
          api.get('/lectures/quota').then(setQuota).catch(() => {});
        }
      } catch {
        // Keep polling on transient network blip
      }
    }, 2200);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [watchedJob, navigate, showToast]);

  function handleJobCreated(newLecture, nextQuota) {
    setLectures((prev) => [newLecture, ...prev]);
    setWatchedJob(newLecture);
    if (nextQuota) setQuota((prev) => ({ ...prev, ...nextQuota }));
  }

  async function handleRetry(lectureId) {
    setRetryingJob(true);
    try {
      const res = await api.post(`/lectures/${lectureId}/retry`);
      const updated = res.lecture || res;
      setWatchedJob(updated);
      if (res.quota) setQuota((prev) => ({ ...prev, ...res.quota }));
      setLectures((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      showToast('Retrying Gemini analysis…');
    } catch (err) {
      showToast(err.message || 'Could not retry lecture.', { err: true });
    } finally {
      setRetryingJob(false);
    }
  }

  async function handleDeleteLecture(item) {
    if (!window.confirm(`Delete "${item.title}" and all of its notes and quiz history?`)) return;
    try {
      await api.del(`/lectures/${item.id}`);
      await deleteLocalMediaFile(item.id);
      setLectures((prev) => prev.filter((l) => l.id !== item.id));
      if (watchedJob?.id === item.id) setWatchedJob(null);
      if (activeLecture?.id === item.id) {
        setActiveLecture(null);
        navigate('/app', { replace: true });
      }
      showToast('Lecture deleted.');
    } catch (err) {
      showToast(err.message || 'Could not delete lecture.', { err: true });
    }
  }

  function handleSelectLecture(item) {
    if (item.status === 'processing' || item.status === 'failed') {
      setWatchedJob(item);
      return;
    }
    openReadyLecture(item);
  }

  const triggerSeek = useCallback((seconds, play = true) => {
    setSeekRequest({ time: seconds, play, seq: Date.now() + Math.random() });
  }, []);

  return (
    <div className="wrap app-section">
      <div className="app-head">
        <div>
          <h2>Your Study Library</h2>
          <p>
            Processed once by Google Gemini and persisted in MongoDB — open any session anytime without re-calling AI.
          </p>
        </div>

        <div className="quota-pill-row">
          <span className="quota-pill" title="Daily study streak">
            <Flame size={14} color="var(--amber)" />
            Streak: <strong>{streak.current}d</strong> (Best {streak.best}d)
          </span>
          {quota && (
            <span className="quota-pill" title="Daily AI processing quota">
              <Sparkles size={14} color="var(--teal)" />
              Daily AI Quota: <strong>{quota.remaining}/{quota.limit}</strong> left
            </span>
          )}
        </div>
      </div>

      <UploadStudio quota={quota} onJobCreated={handleJobCreated} />

      <ProcessingStatusCard
        lecture={watchedJob}
        onRetry={handleRetry}
        retrying={retryingJob}
      />

      <AccountInspector lectures={lectures} streak={streak} quota={quota} />

      <LibraryGrid
        lectures={lectures}
        loading={loadingLibrary}
        error={libraryError}
        activeLectureId={activeLecture?.id}
        onSelect={handleSelectLecture}
        onDelete={handleDeleteLecture}
        onRetry={handleRetry}
        onReload={loadAccountState}
      />

      {loadingActiveLecture && (
        <div className="workspace">
          <div className="state-banner">
            <div>
              <h4>Loading study session…</h4>
              <p>Fetching transcript, chapters, quiz, and flashcards from MongoDB.</p>
            </div>
          </div>
        </div>
      )}

      {!loadingActiveLecture && activeLecture && activeLecture.status === 'ready' && (
        <section ref={workspaceRef} className="workspace" aria-label="Active study workspace">
          <div className="ws-header-card">
            <div className="ws-header-main">
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>
                  Active Study Session
                </div>
                <h2 style={{ fontFamily: 'var(--ff-display)', fontSize: 24, margin: '0 0 4px' }}>
                  {activeLecture.title}
                </h2>
                <div className="ws-session-meta">
                  {fmtTime(activeLecture.duration)} · {activeLecture.chapters?.length || 0} chapters ·{' '}
                  {activeLecture.lines?.length || 0} transcript lines
                </div>
              </div>

              <div className="ws-header-stats">
                <div className="ws-stat">
                  <span className="ws-stat-value">{(activeLecture.type || 'video').toUpperCase()}</span>
                  <span className="ws-stat-label">Type</span>
                </div>
                <div className="ws-stat">
                  <span className="ws-stat-value">{fmtTime(activeLecture.duration)}</span>
                  <span className="ws-stat-label">Duration</span>
                </div>
                <div className="ws-stat">
                  <span className="ws-stat-value">{activeLecture.chapters?.length || 0}</span>
                  <span className="ws-stat-label">Chapters</span>
                </div>
                <div className="ws-stat amber">
                  <span className="ws-stat-value">
                    {activeLecture.bestScore !== null && activeLecture.bestScore !== undefined
                      ? `${activeLecture.bestScore}%`
                      : '—'}
                  </span>
                  <span className="ws-stat-label">Best Score</span>
                </div>
              </div>
            </div>
          </div>

          <MediaPlayer
            lecture={activeLecture}
            currentTime={currentTime}
            onTimeUpdate={setCurrentTime}
            seekRequest={seekRequest}
            localMediaUrl={localMediaUrl}
            onLocalMediaUrlChange={setLocalMediaUrl}
            onStartQuiz={(len) => setQuizModalLen(len)}
          />

          <div className="card transcript-card">
            <div className="ws-tabs" role="tablist" aria-label="Study workspace sections">
              {WORKSPACE_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === t.id}
                  className={`ws-tab-btn ${activeTab === t.id ? 'active' : ''}`}
                  onClick={() => setActiveTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {activeTab === 'transcript' && (
              <TranscriptPanel
                lines={activeLecture.lines || []}
                currentTime={currentTime}
                onSeek={(ts) => triggerSeek(ts, true)}
                onOpenSummary={() => setActiveTab('summary')}
              />
            )}
            {activeTab === 'summary' && <SummaryPanel lecture={activeLecture} />}
            {activeTab === 'insights' && (
              <InsightsPanel lecture={activeLecture} onSeek={(ts) => triggerSeek(ts, true)} />
            )}
            {activeTab === 'flashcards' && (
              <FlashcardsPanel lecture={activeLecture} onSeek={(ts) => triggerSeek(ts, true)} />
            )}
            {activeTab === 'notes' && (
              <NotesPanel
                lecture={activeLecture}
                currentTime={currentTime}
                onSeek={(ts) => triggerSeek(ts, true)}
              />
            )}
          </div>

          <RecommendationsSection
            lecture={activeLecture}
            onSeekChapter={(ts) => triggerSeek(ts, true)}
            onStartQuiz={() => setQuizModalLen('5')}
          />

          {quizModalLen && (
            <QuizModal
              lecture={activeLecture}
              quizLength={quizModalLen}
              localMediaUrl={localMediaUrl}
              onClose={() => setQuizModalLen(null)}
              onReviewMoment={(ts) => {
                setQuizModalLen(null);
                triggerSeek(ts, true);
              }}
              onAttemptSaved={(res) => {
                if (res?.streak) setStreak(res.streak);
                if (res?.bestScore !== undefined) {
                  setActiveLecture((prev) => (prev ? { ...prev, bestScore: res.bestScore } : prev));
                  setLectures((prev) =>
                    prev.map((l) => (l.id === activeLecture.id ? { ...l, bestScore: res.bestScore } : l))
                  );
                }
              }}
            />
          )}
        </section>
      )}
    </div>
  );
}
