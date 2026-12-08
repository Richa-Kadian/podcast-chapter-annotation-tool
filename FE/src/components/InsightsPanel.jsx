import React from 'react';
import { fmtTime } from '../utils/format';

export default function InsightsPanel({ lecture, onSeek }) {
  const insights = lecture?.insights;
  const keyMoments = lecture?.keyMoments || [];

  if (!insights && keyMoments.length === 0) {
    return (
      <div className="state-banner empty">
        <h4>No AI insights available</h4>
        <p>Process a lecture with Gemini to unlock executive insights and pivotal moments.</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {insights && (
        <div className="insights-section" style={{ marginBottom: 0 }}>
          <span className="insights-tag">Executive Overview</span>
          <h4 style={{ margin: '6px 0 10px', fontFamily: 'var(--ff-display)', fontSize: 19 }}>
            Lecture Insights
          </h4>
          <p style={{ margin: '0 0 14px', color: 'var(--mist)', lineHeight: 1.6, fontSize: 14.5 }}>
            {insights.executiveSummary}
          </p>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            {insights.difficulty && (
              <span className="lib-genre-badge">Level: {insights.difficulty}</span>
            )}
            {insights.estimatedStudyMinutes > 0 && (
              <span className="lib-genre-badge">Est. Study: {insights.estimatedStudyMinutes} min</span>
            )}
          </div>

          {insights.keyConcepts?.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {insights.keyConcepts.map((concept, idx) => (
                <span
                  key={idx}
                  style={{
                    fontSize: 12,
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: 'var(--paper)',
                    border: '1px solid var(--line)',
                    color: 'var(--cloud)'
                  }}
                >
                  {concept}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="insights-section" style={{ marginBottom: 0 }}>
        <span className="insights-tag">Key Moments</span>
        <h4 style={{ margin: '6px 0 12px', fontFamily: 'var(--ff-display)', fontSize: 19 }}>
          Pivotal Moments &amp; Quotes (click to jump)
        </h4>
        {keyMoments.length === 0 ? (
          <p style={{ color: 'var(--mist)', fontSize: 13.5, margin: 0 }}>No key moments extracted.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {keyMoments.map((m, idx) => (
              <button
                key={`${m.timestamp}-${idx}`}
                type="button"
                className="insight-moment-item"
                onClick={() => onSeek(m.timestamp)}
              >
                <span className="insight-moment-ts">[{fmtTime(m.timestamp)}]</span>
                <div>
                  <div>
                    <strong>{m.speaker || 'Speaker'}:</strong> "{m.quote}"
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--mist)', marginTop: 4 }}>
                    {m.significance}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
