const StudyProgress = require('../models/StudyProgress');
const WatchProgress = require('../models/WatchProgress');
const SavedMoment = require('../models/SavedMoment');
const QuizAttempt = require('../models/QuizAttempt');
const Note = require('../models/Note');
const AppError = require('../utils/AppError');
const { findOwnedLecture } = require('../services/lectureAccess');
const { toStreakResponse } = require('../services/streakService');

const MAX_CARD_IDS = 5000;
const MAX_WATCH_DELTA_SECONDS = 60;

// GET /api/progress
async function getProgress(req, res) {
  const progress = await StudyProgress.findOrCreateForUser(req.user._id);
  res.json({
    success: true,
    data: {
      streak: toStreakResponse(progress),
      flashcardDecks: progress.flashcards.length
    }
  });
}

// DELETE /api/progress — part of the "Reset account data" button.
async function resetProgress(req, res) {
  await Promise.all([
    StudyProgress.updateOne(
      { user: req.user._id },
      { $set: { currentStreak: 0, bestStreak: 0, lastStudyDate: null, flashcards: [] } }
    ),
    WatchProgress.deleteMany({ user: req.user._id }),
    SavedMoment.deleteMany({ user: req.user._id })
  ]);
  res.json({ success: true, data: { message: 'Study progress reset' } });
}

function findDeck(progress, lectureId) {
  return progress.flashcards.find((deck) => deck.lecture.equals(lectureId));
}

// GET /api/progress/flashcards/:lectureId
async function getFlashcards(req, res) {
  const lecture = await findOwnedLecture(req.params.lectureId, req.user._id, '_id owner');
  const progress = await StudyProgress.findOrCreateForUser(req.user._id);
  const deck = findDeck(progress, lecture._id);

  res.json({
    success: true,
    data: { lecture: lecture.id, known: deck ? deck.known : [], studying: deck ? deck.studying : [] }
  });
}

function cleanCardIds(value, fieldName) {
  if (!Array.isArray(value) || value.length > MAX_CARD_IDS || !value.every((id) => typeof id === 'string')) {
    throw new AppError(400, `${fieldName} must be an array of card id strings`);
  }
  return [...new Set(value)];
}

// PUT /api/progress/flashcards/:lectureId   body: { known: [...], studying: [...] }
async function saveFlashcards(req, res) {
  const lecture = await findOwnedLecture(req.params.lectureId, req.user._id, '_id owner');
  const body = req.body || {};
  const known = cleanCardIds(body.known, 'known');
  const studying = cleanCardIds(body.studying, 'studying');

  if (known.some((id) => studying.includes(id))) {
    throw new AppError(400, 'A card cannot be both known and still studying');
  }

  const progress = await StudyProgress.findOrCreateForUser(req.user._id);
  const deck = findDeck(progress, lecture._id);
  if (deck) {
    deck.known = known;
    deck.studying = studying;
  } else {
    progress.flashcards.push({ lecture: lecture._id, known, studying });
  }
  await progress.save();

  res.json({ success: true, data: { lecture: lecture.id, known, studying } });
}

// PUT /api/progress/watch/:lectureId   body: { lastPosition, secondsDelta }
async function recordWatchProgress(req, res) {
  const lecture = await findOwnedLecture(req.params.lectureId, req.user._id, '_id owner duration');
  const body = req.body || {};

  const rawPos = Number(body.lastPosition);
  if (!Number.isFinite(rawPos) || rawPos < 0) {
    throw new AppError(400, 'lastPosition must be a non-negative number');
  }

  const rawDelta = body.secondsDelta === undefined ? 0 : Number(body.secondsDelta);
  if (!Number.isFinite(rawDelta) || rawDelta < 0) {
    throw new AppError(400, 'secondsDelta must be a non-negative number');
  }

  const clampedPos = lecture.duration > 0 ? Math.min(lecture.duration, rawPos) : rawPos;
  const clampedDelta = Math.min(MAX_WATCH_DELTA_SECONDS, rawDelta);

  const doc = await WatchProgress.findOneAndUpdate(
    { user: req.user._id, lecture: lecture._id },
    {
      $set: {
        lastPosition: Number(clampedPos.toFixed(2)),
        lastWatchedAt: new Date()
      },
      $inc: {
        secondsWatched: Number(clampedDelta.toFixed(2))
      }
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  );

  res.json({ success: true, data: doc });
}

// GET /api/progress/profile
async function getProfileSummary(req, res) {
  const userId = req.user._id;

  const [progress, rawWatches, quizAttempts, rawNotes, rawMoments] = await Promise.all([
    StudyProgress.findOrCreateForUser(userId),
    WatchProgress.find({ user: userId })
      .populate('lecture', 'title type duration ytId status')
      .sort({ lastWatchedAt: -1 }),
    QuizAttempt.find({ user: userId }).select('score totalQuestions percentage lecture createdAt'),
    Note.find({ user: userId })
      .populate('lecture', 'title')
      .sort({ createdAt: -1 }),
    SavedMoment.find({ user: userId })
      .populate('lecture', 'title')
      .sort({ createdAt: -1 })
  ]);

  const watchHistory = rawWatches
    .filter((w) => w.lecture)
    .map((w) => {
      const duration = Number(w.lecture.duration) || 0;
      const lastPosition = Number(w.lastPosition) || 0;
      const secondsWatched = Math.round(Number(w.secondsWatched) || 0);
      const progressPct = duration > 0
        ? Math.min(100, Math.round((Math.max(lastPosition, Math.min(secondsWatched, duration)) / duration) * 100))
        : 0;

      return {
        id: w.id,
        lectureId: w.lecture.id,
        title: w.lecture.title,
        type: w.lecture.type,
        duration,
        lastPosition,
        secondsWatched,
        progressPct,
        lastWatchedAt: w.lastWatchedAt
      };
    });

  const notes = rawNotes
    .filter((n) => n.lecture)
    .map((n) => ({
      id: n.id,
      lectureId: n.lecture.id,
      lectureTitle: n.lecture.title,
      text: n.text,
      time: n.time,
      createdAt: n.createdAt
    }));

  const savedMoments = rawMoments
    .filter((m) => m.lecture)
    .map((m) => ({
      id: m.id,
      lectureId: m.lecture.id,
      lectureTitle: m.lecture.title,
      time: m.time,
      label: m.label,
      createdAt: m.createdAt
    }));

  const studiedLectureIds = new Set();
  watchHistory.forEach((w) => {
    if (w.secondsWatched > 0 || w.lastPosition > 0) studiedLectureIds.add(w.lectureId);
  });
  quizAttempts.forEach((q) => {
    if (q.lecture) studiedLectureIds.add(q.lecture.toString());
  });

  const totalStudySeconds = watchHistory.reduce((sum, w) => sum + w.secondsWatched, 0);
  const quizzesCompleted = quizAttempts.length;
  const totalCorrect = quizAttempts.reduce((sum, q) => sum + (q.score || 0), 0);
  const totalQuestions = quizAttempts.reduce((sum, q) => sum + (q.totalQuestions || 0), 0);
  const quizAccuracy = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
  const streak = toStreakResponse(progress);

  res.json({
    success: true,
    data: {
      user: req.user,
      stats: {
        lecturesStudied: studiedLectureIds.size,
        totalStudySeconds,
        quizzesCompleted,
        quizAccuracy,
        momentsSaved: savedMoments.length,
        currentStreak: streak.current,
        bestStreak: streak.best
      },
      continueWatching: watchHistory[0] || null,
      watchHistory,
      notes,
      savedMoments
    }
  });
}

module.exports = {
  getProgress,
  resetProgress,
  getFlashcards,
  saveFlashcards,
  recordWatchProgress,
  getProfileSummary
};
