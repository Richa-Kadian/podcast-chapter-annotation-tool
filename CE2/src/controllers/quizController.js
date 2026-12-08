const QuizAttempt = require('../models/QuizAttempt');
const StudyProgress = require('../models/StudyProgress');
const AppError = require('../utils/AppError');
const { findOwnedLecture } = require('../services/lectureAccess');
const { recordStudyDay, toStreakResponse } = require('../services/streakService');
const { isNonEmptyString } = require('../utils/validators');

const MAX_QUESTIONS = 100;

function normalizeAnswerText(val) {
  return typeof val === 'string' ? val.trim().toLowerCase() : '';
}

// Grades answers strictly against lecture.quizQuestions stored in MongoDB when
// available, so a client cannot tamper with correctAnswer or scores.
function gradeAnswers(answers, storedQuestions = []) {
  if (!Array.isArray(answers) || answers.length === 0) {
    throw new AppError(400, 'answers must be a non-empty array');
  }
  if (answers.length > MAX_QUESTIONS) {
    throw new AppError(400, `A quiz can have at most ${MAX_QUESTIONS} questions`);
  }

  const hasStoredBank = Array.isArray(storedQuestions) && storedQuestions.length > 0;
  const byId = new Map();
  const byQuestion = new Map();
  if (hasStoredBank) {
    storedQuestions.forEach((q) => {
      if (q.id) byId.set(q.id, q);
      if (q.question) byQuestion.set(normalizeAnswerText(q.question), q);
    });
  }

  return answers.map((answer, index) => {
    const { questionId, question, correctAnswer, selectedAnswer, timestamp, chapter } = answer || {};

    if (hasStoredBank) {
      const stored = (isNonEmptyString(questionId) && byId.get(questionId.trim()))
        || (isNonEmptyString(question) && byQuestion.get(normalizeAnswerText(question)));

      if (!stored) {
        throw new AppError(400, `Answer ${index + 1} does not match a stored question for this lecture`);
      }
      if (!isNonEmptyString(selectedAnswer)) {
        throw new AppError(400, `Answer ${index + 1} needs selectedAnswer`);
      }

      return {
        questionId: stored.id,
        question: stored.question,
        correctAnswer: stored.correctAnswer,
        selectedAnswer: selectedAnswer.trim(),
        isCorrect: normalizeAnswerText(selectedAnswer) === normalizeAnswerText(stored.correctAnswer),
        explanation: stored.explanation,
        quote: stored.quote || '',
        timestamp: Number(stored.timestamp) || 0,
        chapter: stored.chapter || undefined
      };
    }

    if (!isNonEmptyString(question) || !isNonEmptyString(correctAnswer) || !isNonEmptyString(selectedAnswer)) {
      throw new AppError(400, `Answer ${index + 1} needs question, correctAnswer and selectedAnswer`);
    }
    return {
      question,
      correctAnswer,
      selectedAnswer,
      isCorrect: normalizeAnswerText(selectedAnswer) === normalizeAnswerText(correctAnswer),
      timestamp: Number(timestamp) || 0,
      chapter: typeof chapter === 'string' ? chapter : undefined
    };
  });
}

// POST /api/lectures/:lectureId/quiz-check
// Evaluates one question against the stored answer in MongoDB and returns
// immediate feedback + explanation + timestamp for "review the moment".
async function checkQuizQuestion(req, res) {
  const lecture = await findOwnedLecture(req.params.lectureId, req.user._id);
  const { questionId, selectedAnswer } = req.body || {};

  if (!isNonEmptyString(questionId) || !isNonEmptyString(selectedAnswer)) {
    throw new AppError(400, 'questionId and selectedAnswer are required');
  }

  const stored = (lecture.quizQuestions || []).find((q) => q.id === questionId.trim());
  if (!stored) {
    throw new AppError(404, 'Quiz question not found for this lecture');
  }

  const isCorrect = normalizeAnswerText(selectedAnswer) === normalizeAnswerText(stored.correctAnswer);

  res.json({
    success: true,
    data: {
      questionId: stored.id,
      isCorrect,
      correctAnswer: stored.correctAnswer,
      explanation: stored.explanation,
      timestamp: Number(stored.timestamp) || 0,
      chapter: stored.chapter || 'General',
      quote: stored.quote || ''
    }
  });
}

// POST /api/lectures/:lectureId/quiz-attempts
async function createQuizAttempt(req, res) {
  const lecture = await findOwnedLecture(req.params.lectureId, req.user._id);
  const gradedAnswers = gradeAnswers((req.body || {}).answers, lecture.quizQuestions);

  const score = gradedAnswers.filter((answer) => answer.isCorrect).length;
  const totalQuestions = gradedAnswers.length;
  const percentage = Math.round((score / totalQuestions) * 100);

  const attempt = await QuizAttempt.create({
    user: req.user._id,
    lecture: lecture._id,
    answers: gradedAnswers,
    score,
    totalQuestions,
    percentage
  });

  if (lecture.bestScore === null || lecture.bestScore === undefined || percentage > lecture.bestScore) {
    lecture.bestScore = percentage;
    await lecture.save();
  }

  const progress = await StudyProgress.findOrCreateForUser(req.user._id);
  if (recordStudyDay(progress, percentage)) {
    await progress.save();
  }

  res.status(201).json({
    success: true,
    data: {
      attempt,
      bestScore: lecture.bestScore,
      streak: toStreakResponse(progress)
    }
  });
}

// GET /api/lectures/:lectureId/quiz-attempts
async function listQuizAttempts(req, res) {
  const lecture = await findOwnedLecture(req.params.lectureId, req.user._id, '_id owner');
  const attempts = await QuizAttempt.find({ lecture: lecture._id, user: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, data: attempts });
}

module.exports = { checkQuizQuestion, createQuizAttempt, listQuizAttempts, gradeAnswers };
