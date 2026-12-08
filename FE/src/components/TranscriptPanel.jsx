import React, { useEffect, useMemo, useRef } from 'react';
import { findActiveLineIndex, fmtTime } from '../utils/format';

export default function TranscriptPanel({ lines = [], currentTime, onSeek, onOpenSummary }) {
  const activeIdx = useMemo(() => findActiveLineIndex(lines, currentTime), [lines, currentTime]);
  const activeRowRef = useRef(null);

  useEffect(() => {
    if (activeIdx >= 0 && activeRowRef.current) {
      activeRowRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeIdx]);

  if (!lines.length) {
    return (
      <div className="state-banner empty">
        <h4>No transcript lines available</h4>
        <p>This lecture does not have a generated transcript yet.</p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 18 }}>Synced Transcript ({lines.length} segments)</h3>
        <button type="button" className="btn btn-ghost btn-xs" onClick={onOpenSummary}>
          View AI Summary →
        </button>
      </div>

      <div className="transcript-list">
        {lines.map((line, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={`${line.start}-${idx}`}
              ref={isActive ? activeRowRef : null}
              type="button"
              className={`tc-line ${isActive ? 'active' : ''}`}
              onClick={() => onSeek(line.start)}
            >
              <span className="tc-ts">{fmtTime(line.start)}</span>
              <span className="tc-spk" title={line.speaker}>
                {line.speaker || 'Speaker'}
              </span>
              <span className="tc-txt">{line.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
