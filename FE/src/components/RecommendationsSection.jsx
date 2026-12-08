import React from 'react';
import { Sparkles } from 'lucide-react';

export default function RecommendationsSection({ lecture, onSeekChapter, onStartQuiz }) {
  const recommendations = lecture?.recommendations || [];
  if (recommendations.length === 0) return null;

  function handleAction(rec) {
    const topicLower = (rec.topic || '').toLowerCase();
    const match = (lecture.chapters || []).find(
      (c) =>
        c.title.toLowerCase().includes(topicLower) ||
        (c.keyword && topicLower.includes(c.keyword.toLowerCase()))
    );
    if (match) {
      onSeekChapter(match.startTime);
    } else {
      onStartQuiz();
    }
  }

  return (
    <section className="recommendations-container" aria-label="Recommended next study steps">
      <div className="cap-head" style={{ margin: '28px 0 16px' }}>
        <div className="eyebrow">AI Study Plan</div>
        <h2>Recommended Next</h2>
        <p>Personalized follow-up drills generated from the concepts and chapters in this lecture.</p>
      </div>

      <div className="rec-grid">
        {recommendations.map((rec, idx) => (
          <article key={`${rec.title}-${idx}`} className="rec-card">
            <span className="lib-genre-badge">{rec.type || 'Study Drill'}</span>
            <h5>{rec.title}</h5>
            <p style={{ marginBottom: 12 }}>{rec.description}</p>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => handleAction(rec)}
            >
              <Sparkles size={13} /> Focus on {rec.topic || 'this topic'}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
