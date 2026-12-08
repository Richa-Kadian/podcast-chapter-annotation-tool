import React, { useEffect, useState } from 'react';
import { RotateCcw, Check, X } from 'lucide-react';
import { api } from '../api/client';
import { fmtTime } from '../utils/format';
import { useToast } from '../context/ToastContext';

export default function FlashcardsPanel({ lecture, onSeek }) {
  const { showToast } = useToast();
  const cards = lecture?.flashcards || [];

  const [currentIdx, setCurrentIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [knownIds, setKnownIds] = useState([]);
  const [studyingIds, setStudyingIds] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setCurrentIdx(0);
    setFlipped(false);
    setKnownIds([]);
    setStudyingIds([]);
    setLoading(true);

    api.get(`/progress/flashcards/${lecture.id}`)
      .then((saved) => {
        if (!cancelled) {
          setKnownIds(saved.known || []);
          setStudyingIds(saved.studying || []);
        }
      })
      .catch((err) => {
        if (!cancelled) showToast(`Couldn't load flashcard progress: ${err.message}`, { err: true });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [lecture.id, showToast]);

  async function persistPiles(nextKnown, nextStudying) {
    try {
      await api.put(`/progress/flashcards/${lecture.id}`, {
        known: nextKnown,
        studying: nextStudying
      });
    } catch (err) {
      showToast(`Couldn't save flashcard progress: ${err.message}`, { err: true });
    }
  }

  function markCard(pile) {
    const card = cards[currentIdx];
    if (!card) return;
    let nextKnown = knownIds;
    let nextStudying = studyingIds;

    if (pile === 'known') {
      nextKnown = knownIds.includes(card.id) ? knownIds : [...knownIds, card.id];
      nextStudying = studyingIds.filter((id) => id !== card.id);
    } else {
      nextStudying = studyingIds.includes(card.id) ? studyingIds : [...studyingIds, card.id];
      nextKnown = knownIds.filter((id) => id !== card.id);
    }

    setKnownIds(nextKnown);
    setStudyingIds(nextStudying);
    setFlipped(false);
    setCurrentIdx((idx) => idx + 1);
    persistPiles(nextKnown, nextStudying);
  }

  if (loading) {
    return (
      <div className="state-banner">
        <div>
          <h4>Loading flashcard progress…</h4>
          <p>Syncing your deck state from MongoDB.</p>
        </div>
      </div>
    );
  }

  if (cards.length === 0) {
    return (
      <div className="state-banner empty">
        <h4>No flashcards available</h4>
        <p>Lectures processed with Gemini automatically generate active-recall flashcards.</p>
      </div>
    );
  }

  const finished = currentIdx >= cards.length;
  const activeCard = cards[currentIdx];

  return (
    <div className="fc-wrap">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginBottom: 18 }}>
        <h3 style={{ margin: 0, fontSize: 18 }}>Study Flashcards</h3>
        <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 12, color: 'var(--mist)' }}>
          {finished ? `${cards.length} / ${cards.length}` : `Card ${currentIdx + 1} of ${cards.length}`}
        </div>
      </div>

      {finished ? (
        <div className="state-banner empty" style={{ width: '100%', maxWidth: 460 }}>
          <h4 style={{ fontFamily: 'var(--ff-display)', fontSize: 22, color: 'var(--amber)' }}>Deck Complete!</h4>
          <p style={{ marginBottom: 16 }}>
            You reviewed all {cards.length} flashcards for this lecture.
          </p>
          <button
            type="button"
            className="btn btn-amber btn-sm"
            onClick={() => {
              setCurrentIdx(0);
              setFlipped(false);
            }}
          >
            <RotateCcw size={14} /> Review Again
          </button>
        </div>
      ) : (
        <>
          <div className="fc-perspective">
            <button
              type="button"
              className={`fc-card ${flipped ? 'flipped' : ''}`}
              aria-label="Flashcard — press Enter or Space to flip"
              aria-pressed={flipped}
              onClick={() => setFlipped((f) => !f)}
            >
              <div className="fc-face">
                <span className="fc-card-tag">{activeCard.tag || 'Concept'}</span>
                <p className="fc-card-content">{activeCard.front}</p>
                <span className="fc-card-hint">Click or press Enter to reveal answer</span>
              </div>

              <div className="fc-face fc-back">
                <span className="fc-card-tag">
                  {activeCard.tag || 'Concept'} · [{fmtTime(activeCard.timestamp || 0)}]
                </span>
                <p className="fc-card-content" style={{ color: 'var(--amber)' }}>
                  {activeCard.back}
                </p>
                <span className="fc-card-hint">Click to flip back</span>
              </div>
            </button>
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => markCard('studying')}>
              <X size={15} /> Still Studying
            </button>
            <button type="button" className="btn btn-amber btn-sm" onClick={() => markCard('known')}>
              <Check size={15} /> Known
            </button>
            {Number.isFinite(activeCard.timestamp) && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onSeek(activeCard.timestamp)}
              >
                Jump to [{fmtTime(activeCard.timestamp)}]
              </button>
            )}
          </div>
        </>
      )}

      <div className="fc-piles">
        <div className="fc-pile known">
          <div className="fc-pile-num">{knownIds.length}</div>
          <div style={{ fontSize: 11.5, color: 'var(--mist)' }}>Known</div>
        </div>
        <div className="fc-pile studying">
          <div className="fc-pile-num">{studyingIds.length}</div>
          <div style={{ fontSize: 11.5, color: 'var(--mist)' }}>To Review</div>
        </div>
      </div>
    </div>
  );
}
