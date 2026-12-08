const express = require('express');
const { checkQuizQuestion, createQuizAttempt, listQuizAttempts } = require('../controllers/quizController');
const { protect } = require('../middleware/authMiddleware');

// Mounted at /api
const router = express.Router();

router.post('/lectures/:lectureId/quiz-check', protect, checkQuizQuestion);

router.route('/lectures/:lectureId/quiz-attempts')
  .get(protect, listQuizAttempts)
  .post(protect, createQuizAttempt);

module.exports = router;
