import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, ArrowUpRight, Flame, Award } from 'lucide-react';
import { api } from '../api/client';
import { fmtTime } from '../utils/format';
import { useToast } from '../context/ToastContext';

export default function QuizModal({
  lecture,
  quizLength,
  localMediaUrl,
  onClose,
  onReviewMoment,
  onAttemptSaved
}) {
  const { showToast } = useToast();
  const cardRef = useRef(null);

  const questions = useMemo(() => {
    const bank = lecture?.quizQuestions || [];
    if (quizLength === 'all') return bank;
    const count = Math.min(bank.length, Math.max(1, Number(quizLength) || 5));
    return bank.slice(0, count);
  }, [lecture?.quizQuestions, quizLength]);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState(null);
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState(null); // { isCorrect, correctAnswer, explanation, timestamp, chapter, quote }
  const [answers, setAnswers] = useState([]);
  const [missed, setMissed] = useState([]);
  const [finishedResult, setFinishedResult] = useState(null);
  const [submittingAttempt, setSubmittingAttempt] = useState(false);

  const currentQuestion = questions[currentIdx];

  useEffect(() => {
    cardRef.current?.focus();
  }, []);

  const submitAttempt = useCallback(async (collectedAnswers) => {
    setSubmittingAttempt(true);
    try {
      const payload = collectedAnswers.map((a) => ({
        questionId: a.questionId,
        selectedAnswer: a.selectedAnswer
      }));
      const res = await api.post(`/lectures/${lecture.id}/quiz-attempts`, { answers: payload });
      setFinishedResult(res);
      onAttemptSaved?.(res);
    } catch (err) {
      showToast(`Could not save quiz score: ${err.message}`, { err: true });
      const localCorrect = collectedAnswers.filter((a) => a.isCorrect).length;
      const pct = Math.round((localCorrect / collectedAnswers.length) * 100);
      setFinishedResult({
        attempt: { score: localCorrect, totalQuestions: collectedAnswers.length, percentage: pct },
        bestScore: lecture.bestScore,
        streak: null
      });
    } finally {
      setSubmittingAttempt(false);
    }
  }, [lecture.id, lecture.bestScore, onAttemptSaved, showToast]);

  const handleSelectOption = useCallback(async (opt) => {
    if (!currentQuestion || checking || feedback) return;
    setSelectedOption(opt);
    setChecking(true);

    try {
      const checkRes = await api.post(`/lectures/${lecture.id}/quiz-check`, {
        questionId: currentQuestion.id,
        selectedAnswer: opt
      });
      setFeedback(checkRes);

      const entry = {
        questionId: currentQuestion.id,
        question: currentQuestion.question,
        selectedAnswer: opt,
        isCorrect: checkRes.isCorrect,
        timestamp: checkRes.timestamp,
        chapter: checkRes.chapter,
        quote: checkRes.quote
      };
      setAnswers((prev) => [...prev, entry]);

      if (checkRes.isCorrect) {
        showToast('Correct answer!');
      } else {
        setMissed((prev) => [...prev, { ...entry, correctAnswer: checkRes.correctAnswer }]);
      }
    } catch (err) {
      showToast(err.message || 'Could not verify answer.', { err: true });
      setSelectedOption(null);
    } finally {
      setChecking(false);
    }
  }, [currentQuestion, checking, feedback, lecture.id, showToast]);

  const handleNext = useCallback(() => {
    if (currentIdx + 1 >= questions.length) {
      submitAttempt(answers);
    } else {
      setCurrentIdx((idx) => idx + 1);
      setSelectedOption(null);
      setFeedback(null);
    }
  }, [currentIdx, questions.length, submitAttempt, answers]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (finishedResult || submittingAttempt) return;

      if (['1', '2', '3', '4'].includes(e.key) && !feedback && !checking && currentQuestion) {
        const opt = currentQuestion.options[Number(e.key) - 1];
        if (opt) handleSelectOption(opt);
      } else if (e.key === 'Enter' && feedback) {
        e.preventDefault();
        handleNext();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, finishedResult, submittingAttempt, feedback, checking, currentQuestion, handleSelectOption, handleNext]);

  const inlineVideoSrc = lecture.mediaUrl || localMediaUrl;
  const isYoutube = lecture.type === 'youtube' && lecture.ytId;

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Lecture recall quiz"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="quiz-card" ref={cardRef} tabIndex={-1}>
        <button type="button" className="quiz-close" aria-label="Close quiz" onClick={onClose}>
          <X size={18} />
        </button>

        {finishedResult || submittingAttempt ? (
          <div style={{ textAlign: 'center' }}>
            <div className="summary-badge" style={{ color: 'var(--teal)' }}>
              Server-Graded Session Complete
            </div>

            {submittingAttempt ? (
              <p style={{ margin: '28px 0', color: 'var(--mist)' }}>Grading your answers on the server…</p>
            ) : (
              <>
                <div className="results-score">{finishedResult.attempt.percentage}%</div>
                <div style={{ color: 'var(--mist)', fontSize: 14, marginBottom: 20 }}>
                  {finishedResult.attempt.score} of {finishedResult.attempt.totalQuestions} questions correct
                  {finishedResult.bestScore !== null && finishedResult.bestScore !== undefined && (
                    <> · Best Score: <strong>{finishedResult.bestScore}%</strong></>
                  )}
                </div>

                {finishedResult.streak && (
                  <div style={{ marginBottom: 14, fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Flame size={16} color="var(--amber)" />
                    <span>
                      Daily Study Streak:{' '}
                      <strong>
                        {finishedResult.streak.current} {finishedResult.streak.current === 1 ? 'day' : 'days'}
                      </strong>{' '}
                      (Best: {finishedResult.streak.best})
                    </span>
                  </div>
                )}

                <div style={{ marginBottom: 20, fontSize: 14 }}>
                  {finishedResult.attempt.percentage === 100 ? (
                    <span style={{ color: 'var(--amber)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Award size={16} /> Mastery Badge Unlocked!
                    </span>
                  ) : (
                    <span style={{ color: 'var(--teal)' }}>
                      {finishedResult.attempt.percentage >= 60
                        ? 'Passing score — streak day recorded!'
                        : 'Score 60%+ to log a study streak day.'}
                    </span>
                  )}
                </div>

                {missed.length > 0 && (
                  <div
                    style={{
                      textAlign: 'left',
                      background: 'var(--ink-2)',
                      border: '1px solid var(--line)',
                      borderRadius: 8,
                      padding: 16,
                      marginBottom: 20
                    }}
                  >
                    <h4 style={{ margin: '0 0 10px', fontSize: 14, color: 'var(--amber)' }}>
                      Worth another look
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {missed.map((m, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className="insight-moment-item"
                          onClick={() => onReviewMoment(m.timestamp)}
                        >
                          <span className="insight-moment-ts">[{fmtTime(m.timestamp)}]</span>
                          <div>
                            <div style={{ fontWeight: 600 }}>{m.chapter}</div>
                            <div style={{ fontSize: 12.5, color: 'var(--mist)' }}>
                              {m.quote || m.question}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button type="button" className="btn btn-amber" style={{ width: '100%' }} onClick={onClose}>
                  Back to Lecture
                </button>
              </>
            )}
          </div>
        ) : currentQuestion ? (
          <div>
            <div className="quiz-progress">
              <div
                className="quiz-progress-fill"
                style={{ width: `${(currentIdx / questions.length) * 100}%` }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 11, textTransform: 'uppercase', color: 'var(--teal)' }}>
                Question {currentIdx + 1} of {questions.length} · {currentQuestion.chapter || 'Concept'}
              </span>
              <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 11, color: 'var(--mist)' }}>
                Server-Graded Recall
              </span>
            </div>

            <p className="quiz-q">{currentQuestion.question}</p>

            <div className="quiz-opts">
              {currentQuestion.options.map((opt, idx) => {
                const isSelected = selectedOption === opt;
                const isCorrectOpt = feedback && opt.toLowerCase() === feedback.correctAnswer.toLowerCase();
                let cls = 'quiz-opt';
                if (feedback) {
                  if (isCorrectOpt) cls += ' correct';
                  else if (isSelected && !feedback.isCorrect) cls += ' wrong';
                }

                return (
                  <button
                    key={opt}
                    type="button"
                    className={cls}
                    disabled={Boolean(feedback) || checking}
                    onClick={() => handleSelectOption(opt)}
                  >
                    <b>{idx + 1}.</b> {opt}
                  </button>
                );
              })}
            </div>

            {feedback && !feedback.isCorrect && (
              <div className="inline-review">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13 }}>
                    Explained at <strong style={{ color: 'var(--amber)' }}>{fmtTime(feedback.timestamp)}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => onReviewMoment(feedback.timestamp)}
                  >
                    Review in main player <ArrowUpRight size={13} />
                  </button>
                </div>

                <div style={{ fontSize: 13, marginBottom: 8 }}>
                  <span style={{ color: 'var(--ok)', fontWeight: 700 }}>Correct Answer: </span>
                  <strong>{feedback.correctAnswer}</strong>
                </div>

                {feedback.explanation && (
                  <p style={{ fontSize: 13, color: 'var(--mist)', margin: '0 0 10px', lineHeight: 1.5 }}>
                    {feedback.explanation}
                  </p>
                )}

                {feedback.quote && (
                  <div
                    style={{
                      fontFamily: 'var(--ff-mono)',
                      fontSize: 12,
                      background: 'var(--paper)',
                      border: '1px solid var(--line)',
                      padding: '8px 12px',
                      borderRadius: 6
                    }}
                  >
                    "{feedback.quote}"
                  </div>
                )}

                {(isYoutube || inlineVideoSrc) && (
                  <div className="inline-review-player">
                    {isYoutube ? (
                      <>
                        <iframe
                          title="Inline moment review"
                          src={`https://www.youtube.com/embed/${lecture.ytId}?start=${Math.floor(feedback.timestamp)}&rel=0&modestbranding=1`}
                          allow="autoplay; encrypted-media"
                          allowFullScreen
                        />
                        <a
                          href={`https://www.youtube.com/watch?v=${lecture.ytId}&t=${Math.floor(feedback.timestamp)}s`}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            display: 'block',
                            textAlign: 'center',
                            padding: '8px',
                            fontSize: 12,
                            color: 'var(--amber)',
                            textDecoration: 'none'
                          }}
                        >
                          Open at {fmtTime(feedback.timestamp)} on YouTube ↗
                        </a>
                      </>
                    ) : (
                      <video
                        src={inlineVideoSrc}
                        controls
                        playsInline
                        onLoadedMetadata={(e) => {
                          e.currentTarget.currentTime = feedback.timestamp;
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 20 }}>
              <span style={{ fontWeight: 700, color: feedback?.isCorrect ? 'var(--ok)' : 'var(--danger)' }}>
                {checking ? 'Checking answer…' : feedback ? (feedback.isCorrect ? 'Correct!' : 'Missed — review above') : ''}
              </span>

              {feedback && (
                <button type="button" className="btn btn-amber btn-sm" onClick={handleNext}>
                  {currentIdx + 1 >= questions.length ? 'Finish Quiz →' : 'Next Question →'}
                </button>
              )}
            </div>

            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 11, color: 'var(--mist)', marginTop: 14, textAlign: 'center' }}>
              Press 1–4 to answer · Enter for next · Esc to close
            </div>
          </div>
        ) : (
          <div className="state-banner empty">
            <h4>No quiz questions available</h4>
            <p>This lecture does not have any stored quiz questions yet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
