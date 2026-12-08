const express = require('express');
const {
  getProgress,
  resetProgress,
  getFlashcards,
  saveFlashcards,
  recordWatchProgress,
  getProfileSummary
} = require('../controllers/progressController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect);

router.route('/')
  .get(getProgress)
  .delete(resetProgress);

router.get('/profile', getProfileSummary);
router.put('/watch/:lectureId', recordWatchProgress);

router.route('/flashcards/:lectureId')
  .get(getFlashcards)
  .put(saveFlashcards);

module.exports = router;
