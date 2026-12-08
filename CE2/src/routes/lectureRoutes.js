const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const {
  getProcessingQuota,
  createLecture,
  uploadLectureAudio,
  createLectureFromLink,
  retryLectureProcessing,
  getLectureStatus,
  listLectures,
  getLecture,
  updateLecture,
  deleteLecture,
  deleteAllLectures
} = require('../controllers/lectureController');
const { protect } = require('../middleware/authMiddleware');
const { config } = require('../config/env');
const { TEMP_DIR } = require('../services/mediaService');
const AppError = require('../utils/AppError');

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    fs.mkdirSync(TEMP_DIR, { recursive: true });
    cb(null, TEMP_DIR);
  },
  filename(_req, file, cb) {
    const ext = path.extname(file.originalname || '') || '.mp3';
    const safeExt = /^[a-zA-Z0-9.]{1,10}$/.test(ext) ? ext : '.mp3';
    cb(null, `upload_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${safeExt}`);
  }
});

const uploadAudioMiddleware = multer({
  storage,
  limits: {
    fileSize: config.maxAudioUploadMb * 1024 * 1024
  },
  fileFilter(_req, file, cb) {
    const mime = (file.mimetype || '').toLowerCase();
    if (mime.startsWith('audio/') || mime === 'application/ogg' || mime === 'video/webm') {
      cb(null, true);
    } else {
      cb(new AppError(400, 'Only extracted audio files (MP3, WAV, OGG, WEBM, M4A) are accepted for upload.'));
    }
  }
});

const router = express.Router();

router.use(protect);

router.get('/quota', getProcessingQuota);
router.post('/upload', uploadAudioMiddleware.single('audio'), uploadLectureAudio);
router.post('/from-link', createLectureFromLink);

router.route('/')
  .get(listLectures)
  .post(createLecture)
  .delete(deleteAllLectures);

router.get('/:id/status', getLectureStatus);
router.post('/:id/retry', retryLectureProcessing);

router.route('/:id')
  .get(getLecture)
  .put(updateLecture)
  .delete(deleteLecture);

module.exports = router;
