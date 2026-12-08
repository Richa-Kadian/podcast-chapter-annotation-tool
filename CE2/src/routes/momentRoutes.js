const express = require('express');
const { listMoments, createMoment, deleteMoment } = require('../controllers/momentController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.route('/lectures/:lectureId/moments')
  .get(protect, listMoments)
  .post(protect, createMoment);

router.delete('/moments/:id', protect, deleteMoment);

module.exports = router;
