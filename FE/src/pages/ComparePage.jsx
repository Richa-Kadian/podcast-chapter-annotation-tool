import React from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../context/ToastContext';

const ROWS = [
  ['Transcript from uploaded audio/video or YouTube', 'Yes', 'Yes'],
  ['Synced player with O(log n) live-highlighted line', 'No', 'Yes'],
  ['AI chapters & key moments tied to timestamps', 'Partial', 'Yes'],
  ['Quiz questions linked to exact source second', 'No', 'Yes'],
  ['Wrong answer → inline video review at that moment', 'No', 'Yes'],
  ['Server-graded quizzes, flashcards & study streaks', 'No — one-off output', 'Yes'],
  ['Keyword search that jumps straight into playback', 'No', 'Yes']
];

export default function ComparePage() {
  const { showToast } = useToast();

  return (
    <div className="wrap" style={{ paddingBottom: 80 }}>
      <div className="page-head">
        <div className="eyebrow">Why not just a generic summarizer</div>
        <h2>Not another wall-of-text generator.</h2>
        <p>
          Most tools hand you a static summary and stop there. Momento keeps your transcript wired to everything after
          it — chapters, notes, flashcards, and quiz questions all know the exact second they came from.
        </p>
      </div>

      <table className="compare-table">
        <thead>
          <tr>
            <th scope="col">Capability</th>
            <th scope="col">Generic AI Tools</th>
            <th scope="col">Momento</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([feature, other, momento]) => (
            <tr
              key={feature}
              tabIndex={0}
              role="button"
              aria-label={`Details about ${feature}`}
              onClick={() => showToast(`"${feature}" — built end-to-end in Momento.`)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  showToast(`"${feature}" — built end-to-end in Momento.`);
                }
              }}
            >
              <td className="feat">{feature}</td>
              <td className="no">{other}</td>
              <td className="yes">{momento}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p style={{ color: 'var(--mist)', fontSize: 14.5, maxWidth: 660, lineHeight: 1.6 }}>
        Transcription alone is a commodity API call. The real learning leverage is the connective tissue: timestamps that
        tie every quiz mistake and note directly back to the player so a weak concept becomes a 10-second fix.
      </p>

      <Link to="/app" className="btn btn-amber" style={{ marginTop: 18 }}>
        Open Study Studio ↗
      </Link>
    </div>
  );
}
