import React from 'react';
import { Copy, Download } from 'lucide-react';
import { fmtTime } from '../utils/format';
import { useToast } from '../context/ToastContext';

export default function SummaryPanel({ lecture }) {
  const { showToast } = useToast();
  const summary = lecture?.summary;

  function buildMarkdown() {
    const chaptersMd = (lecture.chapters || [])
      .map((c) => `- **[${fmtTime(c.startTime)}]** ${c.title}`)
      .join('\n');
    const takeawaysMd = (summary?.takeaways || []).map((t) => `- ${t}`).join('\n');

    return [
      `# ${lecture.title} — Study Summary`,
      '',
      `## Core Takeaway`,
      summary?.keyTakeaway || '',
      '',
      `## Overview`,
      summary?.overview || '',
      '',
      `## Key Takeaways`,
      takeawaysMd,
      '',
      `## Chapters`,
      chaptersMd
    ].join('\n');
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(buildMarkdown());
      showToast('Summary copied to clipboard!');
    } catch {
      showToast('Could not access clipboard.', { err: true });
    }
  }

  function handleDownload() {
    const blob = new Blob([buildMarkdown()], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(lecture.title || 'lecture').toLowerCase().replace(/[^a-z0-9]+/g, '_')}_summary.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Summary exported as Markdown.');
  }

  if (!summary || (!summary.overview && !summary.takeaways?.length)) {
    return (
      <div className="state-banner empty">
        <h4>No summary stored for this lecture</h4>
        <p>Lectures processed with Gemini include an AI overview, key takeaway, and chapter outline.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="summary-header-box">
        <div className="summary-badge">Saved Gemini Summary</div>
        <h3 style={{ margin: '6px 0 6px', fontFamily: 'var(--ff-display)', fontSize: 22 }}>
          {lecture.title}
        </h3>
        {summary.keyTakeaway && (
          <p style={{ margin: '0 0 14px', color: 'var(--cloud)', fontSize: 14.5 }}>
            <strong>Key Takeaway:</strong> {summary.keyTakeaway}
          </p>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleCopy}>
            <Copy size={14} /> Copy Markdown
          </button>
          <button type="button" className="btn btn-amber btn-sm" onClick={handleDownload}>
            <Download size={14} /> Export Summary
          </button>
        </div>
      </div>

      <div style={{ fontSize: 14.5, lineHeight: 1.7, color: 'var(--cloud)' }}>
        <p style={{ whiteSpace: 'pre-line', marginTop: 0 }}>{summary.overview}</p>

        {summary.takeaways?.length > 0 && (
          <>
            <h4 style={{ color: 'var(--teal)', margin: '20px 0 8px' }}>Key Takeaways</h4>
            <ul className="summary-takeaway-list">
              {summary.takeaways.map((item, idx) => (
                <li key={idx} style={{ color: 'var(--mist)' }}>
                  <span style={{ color: 'var(--cloud)' }}>{item}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {lecture.chapters?.length > 0 && (
          <>
            <h4 style={{ color: 'var(--teal)', margin: '20px 0 8px' }}>Chapter Outline</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {lecture.chapters.map((c, idx) => (
                <div
                  key={`${c.title}-${idx}`}
                  style={{
                    background: 'var(--ink-2)',
                    padding: '8px 12px',
                    borderRadius: 6,
                    fontFamily: 'var(--ff-mono)',
                    fontSize: 12.5
                  }}
                >
                  <span style={{ color: 'var(--amber)', marginRight: 10 }}>[{fmtTime(c.startTime)}]</span>
                  <span>{c.title}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
