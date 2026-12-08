import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpen, Clock, CheckSquare, Target, Bookmark, Flame,
  Play, Search, RefreshCw, AlertCircle, Trash2, Calendar, Mail
} from 'lucide-react';
import { api } from '../api/client';
import { fmtTime } from '../utils/format';
import { useToast } from '../context/ToastContext';

function formatStudyTime(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (s === 0) return '0m';
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  } catch {
    return '—';
  }
}

export default function ProfilePage() {
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [noteSearch, setNoteSearch] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.get('/progress/profile');
      setProfile(data);
    } catch (err) {
      setError(err.message || 'Could not load your profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    function onReset() {
      loadProfile();
    }
    window.addEventListener('momento:account-reset', onReset);
    return () => window.removeEventListener('momento:account-reset', onReset);
  }, [loadProfile]);

  async function handleDeleteMoment(momentId) {
    try {
      await api.del(`/moments/${momentId}`);
      setProfile((prev) => {
        if (!prev) return prev;
        const nextMoments = prev.savedMoments.filter((m) => m.id !== momentId);
        return {
          ...prev,
          savedMoments: nextMoments,
          stats: { ...prev.stats, momentsSaved: nextMoments.length }
        };
      });
      showToast('Saved moment removed.');
    } catch (err) {
      showToast(err.message || 'Could not remove saved moment.', { err: true });
    }
  }

  const filteredNotes = useMemo(() => {
    const notes = profile?.notes || [];
    const q = noteSearch.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.text.toLowerCase().includes(q) ||
        (n.lectureTitle || '').toLowerCase().includes(q)
    );
  }, [profile?.notes, noteSearch]);

  if (loading) {
    return (
      <div className="wrap app-section">
        <div className="skeleton-card" style={{ height: 120, marginBottom: 24 }} />
        <div className="skeleton-grid">
          <div className="skeleton-card" />
          <div className="skeleton-card" />
          <div className="skeleton-card" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="wrap app-section">
        <div className="state-banner error">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <AlertCircle size={20} color="var(--danger)" />
            <div>
              <h4>Could not load your profile</h4>
              <p>{error}</p>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={loadProfile}>
            <RefreshCw size={14} /> Try Again
          </button>
        </div>
      </div>
    );
  }

  const { user, stats, continueWatching, watchHistory = [], savedMoments = [] } = profile || {};

  return (
    <div className="wrap app-section">
      {/* User Identity Card */}
      <section className="card profile-hero-card" aria-label="Account details">
        <div className="profile-identity">
          <div className="profile-avatar-lg" aria-hidden="true">
            {(user?.name || 'U').charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="eyebrow" style={{ marginBottom: 6 }}>Student Profile</div>
            <h1 style={{ fontFamily: 'var(--ff-display)', fontSize: 28, margin: '0 0 8px' }}>
              {user?.name || 'Learner'}
            </h1>
            <div className="profile-meta-row">
              <span><Mail size={14} /> {user?.email}</span>
              <span><Calendar size={14} /> Joined {formatDate(user?.createdAt)}</span>
            </div>
          </div>
        </div>

        <Link to="/app" className="btn btn-amber btn-sm">
          Open Study Studio →
        </Link>
      </section>

      {/* My Learning Journey */}
      <section style={{ marginTop: 32 }} aria-label="My Learning Journey">
        <div className="cap-head" style={{ margin: '0 0 18px' }}>
          <div className="eyebrow">Progress Overview</div>
          <h2 style={{ fontSize: 26, margin: 0 }}>My Learning Journey</h2>
        </div>

        <div className="journey-grid">
          <div className="journey-card">
            <div className="journey-icon"><BookOpen size={18} /></div>
            <div className="journey-val">{stats?.lecturesStudied ?? 0}</div>
            <div className="journey-lbl">Lectures Studied</div>
          </div>

          <div className="journey-card">
            <div className="journey-icon"><Clock size={18} /></div>
            <div className="journey-val">{formatStudyTime(stats?.totalStudySeconds)}</div>
            <div className="journey-lbl">Total Study Time</div>
          </div>

          <div className="journey-card">
            <div className="journey-icon"><CheckSquare size={18} /></div>
            <div className="journey-val">{stats?.quizzesCompleted ?? 0}</div>
            <div className="journey-lbl">Quizzes Completed</div>
          </div>

          <div className="journey-card">
            <div className="journey-icon"><Target size={18} /></div>
            <div className="journey-val">{stats?.quizAccuracy ?? 0}%</div>
            <div className="journey-lbl">Quiz Accuracy</div>
          </div>

          <div className="journey-card">
            <div className="journey-icon"><Bookmark size={18} /></div>
            <div className="journey-val">{stats?.momentsSaved ?? 0}</div>
            <div className="journey-lbl">Moments Saved</div>
          </div>

          <div className="journey-card amber">
            <div className="journey-icon"><Flame size={18} /></div>
            <div className="journey-val">{stats?.currentStreak ?? 0}d</div>
            <div className="journey-lbl">
              Current Streak (Best: {stats?.bestStreak ?? 0}d)
            </div>
          </div>
        </div>
      </section>

      {/* Continue Where You Left Off */}
      <section style={{ marginTop: 36 }} aria-label="Continue where you left off">
        <h3 className="profile-section-title">Continue where you left off</h3>
        {continueWatching ? (
          <div className="card continue-card">
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <span className="lib-genre-badge">{continueWatching.type || 'video'}</span>
                <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 12, color: 'var(--mist)' }}>
                  Last watched {formatDate(continueWatching.lastWatchedAt)}
                </span>
              </div>
              <h4 style={{ fontFamily: 'var(--ff-display)', fontSize: 20, margin: '0 0 8px' }}>
                {continueWatching.title}
              </h4>
              <div className="pbar-track" style={{ maxWidth: 420 }}>
                <div className="pbar-fill" style={{ width: `${continueWatching.progressPct}%` }} />
              </div>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 12, color: 'var(--mist)', marginTop: 8 }}>
                Paused at <strong>{fmtTime(continueWatching.lastPosition)}</strong> of{' '}
                {fmtTime(continueWatching.duration)} ({continueWatching.progressPct}%)
              </div>
            </div>

            <button
              type="button"
              className="btn btn-amber"
              onClick={() =>
                navigate(`/app/${continueWatching.lectureId}?t=${Math.floor(continueWatching.lastPosition)}`)
              }
            >
              <Play size={16} /> Resume at {fmtTime(continueWatching.lastPosition)}
            </button>
          </div>
        ) : (
          <div className="state-banner empty" style={{ padding: 28 }}>
            <h4>No lectures watched yet</h4>
            <p>Start playing any lecture in Study Studio and your resume position will appear right here.</p>
          </div>
        )}
      </section>

      {/* Watch History */}
      <section style={{ marginTop: 36 }} aria-label="Watch history">
        <h3 className="profile-section-title">Watch History</h3>
        {watchHistory.length === 0 ? (
          <div className="state-banner empty" style={{ padding: 28 }}>
            <h4>Your watch history is empty</h4>
            <p>Watch a lecture in Study Studio to track your progress and study time.</p>
          </div>
        ) : (
          <div className="profile-list">
            {watchHistory.map((item) => (
              <div key={item.id} className="profile-list-item">
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4, flexWrap: 'wrap' }}>
                    <span className="lib-genre-badge">{item.type || 'video'}</span>
                    <strong style={{ fontSize: 15 }}>{item.title}</strong>
                  </div>
                  <div className="pbar-track" style={{ maxWidth: 340, marginTop: 8 }}>
                    <div className="pbar-fill" style={{ width: `${item.progressPct}%` }} />
                  </div>
                  <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 11.5, color: 'var(--mist)', marginTop: 6 }}>
                    {item.progressPct}% · {formatStudyTime(item.secondsWatched)} studied · Last position{' '}
                    {fmtTime(item.lastPosition)} / {fmtTime(item.duration)}
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => navigate(`/app/${item.lectureId}?t=${Math.floor(item.lastPosition)}`)}
                >
                  <Play size={14} /> Open
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Saved Moments */}
      <section style={{ marginTop: 36 }} aria-label="Saved moments">
        <h3 className="profile-section-title">Saved Moments ({savedMoments.length})</h3>
        {savedMoments.length === 0 ? (
          <div className="state-banner empty" style={{ padding: 28 }}>
            <h4>No moments saved yet</h4>
            <p>Click "Save Moment" in the lecture player to bookmark key explanations here.</p>
          </div>
        ) : (
          <div className="profile-list">
            {savedMoments.map((m) => (
              <div key={m.id} className="profile-list-item">
                <button
                  type="button"
                  className="note-seek-btn"
                  onClick={() => navigate(`/app/${m.lectureId}?t=${Math.floor(m.time)}`)}
                >
                  <span className="note-ts">[{fmtTime(m.time)}]</span>
                  <span>
                    <strong>{m.lectureTitle}</strong> — {m.label}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  aria-label="Delete saved moment"
                  style={{ border: 'none', color: 'var(--danger)' }}
                  onClick={() => handleDeleteMoment(m.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Personal Timestamp Notes */}
      <section style={{ marginTop: 36, marginBottom: 20 }} aria-label="Personal Timestamp Notes">
        <div className="lib-toolbar">
          <h3 className="profile-section-title" style={{ margin: 0 }}>
            Personal Timestamp Notes ({profile?.notes?.length ?? 0})
          </h3>
          <div style={{ position: 'relative', width: '100%', maxWidth: 300 }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--mist)' }}
            />
            <input
              type="search"
              className="field"
              style={{ paddingLeft: 34, paddingTop: 8, paddingBottom: 8, fontSize: 13 }}
              placeholder="Search notes or lecture title…"
              aria-label="Search personal notes"
              value={noteSearch}
              onChange={(e) => setNoteSearch(e.target.value)}
            />
          </div>
        </div>

        {(profile?.notes?.length ?? 0) === 0 ? (
          <div className="state-banner empty" style={{ padding: 28 }}>
            <h4>No timestamp notes yet</h4>
            <p>Add notes while studying any lecture and they will all be searchable here.</p>
          </div>
        ) : filteredNotes.length === 0 ? (
          <div className="state-banner empty" style={{ padding: 24 }}>
            <h4>No matching notes</h4>
            <p>Try a different keyword or clear the search filter.</p>
          </div>
        ) : (
          <div className="profile-list">
            {filteredNotes.map((note) => (
              <button
                key={note.id}
                type="button"
                className="profile-list-item profile-note-jump"
                onClick={() => navigate(`/app/${note.lectureId}?t=${Math.floor(note.time)}`)}
              >
                <span className="note-ts">[{fmtTime(note.time)}]</span>
                <div style={{ textAlign: 'left', flex: 1 }}>
                  <div style={{ fontSize: 12, color: 'var(--amber)', fontWeight: 600, marginBottom: 2 }}>
                    {note.lectureTitle}
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--cloud)' }}>{note.text}</div>
                </div>
                <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 12, color: 'var(--teal)' }}>
                  Jump ↗
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
