import React, { useMemo, useState } from 'react';
import { Trash2, RefreshCw, Play, AlertCircle, BookOpen } from 'lucide-react';
import { fmtTime } from '../utils/format';

export default function LibraryGrid({
  lectures,
  loading,
  error,
  activeLectureId,
  onSelect,
  onDelete,
  onRetry,
  onReload
}) {
  const [filterQuery, setFilterQuery] = useState('');

  const filtered = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return lectures;
    return lectures.filter(
      (item) =>
        item.title?.toLowerCase().includes(q) ||
        item.type?.toLowerCase().includes(q)
    );
  }, [lectures, filterQuery]);

  if (loading) {
    return (
      <section className="lib-section" aria-label="Loading library">
        <div className="lib-toolbar">
          <h3>Your Lectures</h3>
        </div>
        <div className="skeleton-grid">
          <div className="skeleton-card" />
          <div className="skeleton-card" />
          <div className="skeleton-card" />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="lib-section" aria-label="Library error">
        <div className="state-banner error">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <AlertCircle size={20} color="var(--danger)" />
            <div>
              <h4>Could not load your library</h4>
              <p>{error}</p>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onReload}>
            <RefreshCw size={14} /> Try Again
          </button>
        </div>
      </section>
    );
  }

  if (lectures.length === 0) {
    return (
      <section className="lib-section" aria-label="Empty library">
        <div className="state-banner empty">
          <BookOpen size={30} color="var(--teal)" />
          <h4>No lectures in your library yet</h4>
          <p>
            Upload a recording or paste a YouTube / direct video link above. Gemini will transcribe it and build your
            chapters, summary, flashcards, and recall quiz once — stored permanently in your account.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="lib-section" aria-label="Study library">
      <div className="lib-toolbar">
        <h3>Your Lectures ({lectures.length})</h3>
        <input
          type="search"
          className="field"
          style={{ maxWidth: 280, padding: '8px 12px', fontSize: 13 }}
          placeholder="Filter lectures by title…"
          aria-label="Filter lectures"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="state-banner empty">
          <h4>No matching lectures</h4>
          <p>Try a different filter term or clear the search input.</p>
        </div>
      ) : (
        <div className="lib-grid">
          {filtered.map((item) => {
            const status = item.status || 'ready';
            const isActive = activeLectureId === item.id;
            return (
              <article
                key={item.id}
                className={`lib-card ${isActive ? 'active' : ''}`}
              >
                <div>
                  <div className="lib-card-top">
                    <div className="lib-badges">
                      <span className="lib-genre-badge">{item.type || 'video'}</span>
                      <span className={`status-badge ${status}`}>
                        {status === 'processing'
                          ? `Processing ${item.processingProgress || 0}%`
                          : status === 'failed'
                            ? 'Failed'
                            : 'Ready'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      aria-label={`Delete ${item.title}`}
                      onClick={() => onDelete(item)}
                      style={{ border: 'none', padding: 4 }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <h4 style={{ marginTop: 10 }}>{item.title}</h4>
                  {status === 'failed' && item.errorMessage && (
                    <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--danger)' }}>
                      {item.errorMessage}
                    </p>
                  )}
                </div>

                <div>
                  <div className="lib-card-meta" style={{ marginBottom: 12 }}>
                    {fmtTime(item.duration)} · {item.chapters?.length || 0} chapters · Best:{' '}
                    {item.bestScore !== null && item.bestScore !== undefined ? `${item.bestScore}%` : '—'}
                  </div>

                  <div className="lib-card-actions">
                    {status === 'failed' ? (
                      <button
                        type="button"
                        className="btn btn-amber btn-sm"
                        style={{ width: '100%' }}
                        onClick={() => onRetry(item.id)}
                      >
                        <RefreshCw size={14} /> Retry
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={`btn ${isActive ? 'btn-teal' : 'btn-ghost'} btn-sm`}
                        style={{ width: '100%' }}
                        onClick={() => onSelect(item)}
                      >
                        <Play size={14} />
                        {status === 'processing' ? 'View Progress' : isActive ? 'Opened' : 'Open Session'}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
