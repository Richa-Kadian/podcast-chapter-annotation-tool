import React from 'react';
import { Check, Loader2, RefreshCw, AlertTriangle } from 'lucide-react';

const STEPS = [
  { key: 'prepare', label: '1. Prepare Audio / Link', match: ['queued', 'fetching_media', 'extracting_audio'] },
  { key: 'transcribe', label: '2. Gemini Transcription', match: ['transcribing'] },
  { key: 'studykit', label: '3. Chapters, Quiz & Cards', match: ['generating_study_kit'] },
  { key: 'ready', label: '4. Saved to MongoDB', match: ['ready'] }
];

function getStepState(stepIndex, currentStep, status, failedStep) {
  const order = {
    queued: 0,
    fetching_media: 0,
    extracting_audio: 0,
    transcribing: 1,
    generating_study_kit: 2,
    ready: 4
  };
  if (status === 'failed') {
    const failedIdx = order[failedStep] ?? 0;
    if (stepIndex < failedIdx) return 'done';
    if (stepIndex === failedIdx) return 'error';
    return 'pending';
  }
  const activeIdx = order[currentStep] ?? 0;
  if (stepIndex < activeIdx) return 'done';
  if (stepIndex === activeIdx) return 'running';
  return 'pending';
}

export default function ProcessingStatusCard({ lecture, onRetry, retrying }) {
  if (!lecture || lecture.status === 'ready') return null;

  const isFailed = lecture.status === 'failed';
  const pct = isFailed ? 100 : Math.max(8, lecture.processingProgress || 10);

  return (
    <section
      className="card pipeline-card"
      aria-live="polite"
      aria-label="Lecture processing progress"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <div className="summary-badge" style={{ color: isFailed ? 'var(--danger)' : 'var(--teal)' }}>
            {isFailed ? 'Processing Failed' : 'Asynchronous Gemini Pipeline Running'}
          </div>
          <h3 style={{ fontFamily: 'var(--ff-display)', fontSize: 20, margin: '6px 0 4px' }}>
            {lecture.title}
          </h3>
          <p style={{ margin: 0, fontSize: 13.5, color: isFailed ? 'var(--danger)' : 'var(--mist)' }}>
            {isFailed
              ? (lecture.errorMessage || 'Something went wrong while analyzing this recording.')
              : 'Analyzing your lecture with Google Gemini and saving everything to MongoDB…'}
          </p>
        </div>

        {isFailed && (
          <button
            type="button"
            className="btn btn-amber btn-sm"
            disabled={retrying}
            onClick={() => onRetry(lecture.id)}
          >
            <RefreshCw size={14} className={retrying ? 'spin' : ''} />
            {retrying ? 'Retrying…' : 'Retry Processing'}
          </button>
        )}
      </div>

      <div className="process-bar" style={{ marginTop: 16 }}>
        <div className="pbar-track">
          <div
            className="pbar-fill"
            style={{
              width: `${pct}%`,
              background: isFailed ? 'var(--danger)' : undefined
            }}
          />
        </div>
      </div>

      <div className="pipeline-steps-grid">
        {STEPS.map((step, idx) => {
          const st = getStepState(idx, lecture.processingStep, lecture.status, lecture.failedStep);
          return (
            <div key={step.key} className={`p-step ${st}`}>
              <div className="p-icon">
                {st === 'done' && <Check size={13} />}
                {st === 'running' && <Loader2 size={13} className="spin" />}
                {st === 'error' && <AlertTriangle size={13} />}
                {st === 'pending' && idx + 1}
              </div>
              <span style={{ fontWeight: 600 }}>{step.label}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
