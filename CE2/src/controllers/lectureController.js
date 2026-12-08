const Lecture = require('../models/Lecture');
const Note = require('../models/Note');
const QuizAttempt = require('../models/QuizAttempt');
const StudyProgress = require('../models/StudyProgress');
const WatchProgress = require('../models/WatchProgress');
const SavedMoment = require('../models/SavedMoment');
const AppError = require('../utils/AppError');
const { config } = require('../config/env');
const { findOwnedLecture } = require('../services/lectureAccess');
const { getQuotaStatus, consumeProcessingQuota } = require('../services/quotaService');
const {
  extractYouTubeId,
  normalizeYouTubeUrl,
  assertPublicHttpUrl,
  safeUnlink
} = require('../services/mediaService');
const { enqueueLectureJob } = require('../services/lectureProcessor');

const CREATE_FIELDS = ['title', 'type', 'ytId', 'mediaUrl', 'duration', 'genre', 'lines', 'chapters'];
const UPDATE_FIELDS = ['title', 'duration', 'genre', 'lines', 'chapters'];

function pickFields(body, allowedFields) {
  const picked = {};
  allowedFields.forEach((field) => {
    if (body[field] !== undefined) picked[field] = body[field];
  });
  return picked;
}

// Strips quiz answers & explanations from lecture responses so the browser
// cannot inspect correct answers before grading on the server.
function sanitizeLectureForClient(lecture) {
  const obj = typeof lecture.toJSON === 'function' ? lecture.toJSON() : { ...lecture };
  if (Array.isArray(obj.quizQuestions)) {
    obj.quizQuestions = obj.quizQuestions.map((q) => ({
      id: q.id,
      question: q.question,
      options: q.options,
      timestamp: q.timestamp,
      chapter: q.chapter
    }));
  }
  return obj;
}

// GET /api/lectures/quota
async function getProcessingQuota(req, res) {
  const quota = await getQuotaStatus(req.user._id);
  res.json({ success: true, data: quota });
}

// POST /api/lectures (legacy / direct JSON creation)
async function createLecture(req, res) {
  const data = pickFields(req.body || {}, CREATE_FIELDS);
  const lecture = await Lecture.create({ ...data, owner: req.user._id });
  res.status(201).json({ success: true, data: sanitizeLectureForClient(lecture) });
}

// POST /api/lectures/upload (multipart compressed audio -> async Gemini job)
async function uploadLectureAudio(req, res) {
  if (!req.file) {
    throw new AppError(400, 'Please attach an extracted audio file to process.');
  }

  const rawDuration = Number(req.body?.duration);
  const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;

  if (duration > config.maxVideoDurationSeconds) {
    await safeUnlink(req.file.path);
    throw new AppError(
      400,
      `Recording is ${Math.ceil(duration / 60)} minutes long, which exceeds the ${Math.floor(config.maxVideoDurationSeconds / 60)}-minute maximum.`
    );
  }

  let quota;
  try {
    quota = await consumeProcessingQuota(req.user._id);
  } catch (err) {
    await safeUnlink(req.file.path);
    throw err;
  }

  const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const fallbackTitle = req.file.originalname
    ? req.file.originalname.replace(/\.[^/.]+$/, '').slice(0, 200)
    : 'Uploaded Lecture';
  const type = req.body?.type === 'audio' ? 'audio' : 'video';
  const genre = typeof req.body?.genre === 'string' && req.body.genre.trim()
    ? req.body.genre.trim().slice(0, 60)
    : 'Lecture Study';

  const lecture = await Lecture.create({
    owner: req.user._id,
    title: (rawTitle || fallbackTitle || 'Uploaded Lecture').slice(0, 200),
    type,
    duration,
    genre,
    status: 'processing',
    processingStep: 'queued',
    processingProgress: 10,
    tempAudioPath: req.file.path,
    tempAudioMimeType: req.file.mimetype || 'audio/mp3'
  });

  enqueueLectureJob(lecture._id);

  res.status(202).json({
    success: true,
    data: {
      lecture: sanitizeLectureForClient(lecture),
      quota
    }
  });
}

// POST /api/lectures/from-link (YouTube or direct video link -> async Gemini job)
async function createLectureFromLink(req, res) {
  const { url, title, genre } = req.body || {};
  if (typeof url !== 'string' || !url.trim()) {
    throw new AppError(400, 'Please provide a YouTube or direct video URL.');
  }

  const cleanUrl = url.trim();
  const ytId = extractYouTubeId(cleanUrl);

  if (!ytId) {
    await assertPublicHttpUrl(cleanUrl);
  }

  const quota = await consumeProcessingQuota(req.user._id);

  const resolvedTitle = typeof title === 'string' && title.trim()
    ? title.trim().slice(0, 200)
    : (ytId ? `YouTube Lecture (${ytId})` : 'Web Video Lecture');

  const lecture = await Lecture.create({
    owner: req.user._id,
    title: resolvedTitle,
    type: ytId ? 'youtube' : 'video',
    ytId: ytId || undefined,
    mediaUrl: ytId ? undefined : cleanUrl,
    sourceUrl: ytId ? normalizeYouTubeUrl(ytId) : cleanUrl,
    duration: 0,
    genre: typeof genre === 'string' && genre.trim() ? genre.trim().slice(0, 60) : 'Online Lecture',
    status: 'processing',
    processingStep: 'fetching_media',
    processingProgress: 10
  });

  enqueueLectureJob(lecture._id);

  res.status(202).json({
    success: true,
    data: {
      lecture: sanitizeLectureForClient(lecture),
      quota
    }
  });
}

// POST /api/lectures/:id/retry
async function retryLectureProcessing(req, res) {
  const lecture = await findOwnedLecture(req.params.id, req.user._id, '+tempAudioPath +tempAudioMimeType');

  if (lecture.status === 'ready') {
    throw new AppError(400, 'This lecture has already finished processing.');
  }
  if (lecture.status === 'processing') {
    throw new AppError(409, 'This lecture is currently processing.');
  }

  const isLocalUpload = lecture.type !== 'youtube' && !lecture.mediaUrl && !lecture.sourceUrl;
  if (isLocalUpload && !lecture.tempAudioPath) {
    throw new AppError(400, 'The temporary audio for this upload expired. Please upload the file again.');
  }

  const quota = await consumeProcessingQuota(req.user._id);

  lecture.status = 'processing';
  lecture.processingStep = 'queued';
  lecture.processingProgress = 10;
  lecture.failedStep = null;
  lecture.errorMessage = null;
  await lecture.save();

  enqueueLectureJob(lecture._id);

  res.status(202).json({
    success: true,
    data: {
      lecture: sanitizeLectureForClient(lecture),
      quota
    }
  });
}

// GET /api/lectures/:id/status
async function getLectureStatus(req, res) {
  const lecture = await findOwnedLecture(
    req.params.id,
    req.user._id,
    'owner title type ytId mediaUrl duration status processingStep processingProgress failedStep errorMessage processedAt'
  );
  res.json({ success: true, data: lecture });
}

// GET /api/lectures
async function listLectures(req, res) {
  const lectures = await Lecture.find({ owner: req.user._id })
    .select('-lines -quizQuestions -flashcards -summary -insights -keyMoments -recommendations')
    .sort({ createdAt: -1 });
  res.json({ success: true, data: lectures });
}

// GET /api/lectures/:id
async function getLecture(req, res) {
  const lecture = await findOwnedLecture(req.params.id, req.user._id);
  res.json({ success: true, data: sanitizeLectureForClient(lecture) });
}

// PUT /api/lectures/:id
async function updateLecture(req, res) {
  const updates = pickFields(req.body || {}, UPDATE_FIELDS);
  if (Object.keys(updates).length === 0) {
    throw new AppError(400, `Nothing to update. Allowed fields: ${UPDATE_FIELDS.join(', ')}`);
  }

  const lecture = await findOwnedLecture(req.params.id, req.user._id);
  Object.assign(lecture, updates);
  await lecture.save();
  res.json({ success: true, data: sanitizeLectureForClient(lecture) });
}

async function deleteLectureData(userId, lectures) {
  const lectureIds = lectures.map((l) => l._id);
  await Promise.all([
    Note.deleteMany({ user: userId, lecture: { $in: lectureIds } }),
    QuizAttempt.deleteMany({ user: userId, lecture: { $in: lectureIds } }),
    WatchProgress.deleteMany({ user: userId, lecture: { $in: lectureIds } }),
    SavedMoment.deleteMany({ user: userId, lecture: { $in: lectureIds } }),
    StudyProgress.updateOne({ user: userId }, { $pull: { flashcards: { lecture: { $in: lectureIds } } } }),
    ...lectures.map((l) => safeUnlink(l.tempAudioPath))
  ]);
  await Lecture.deleteMany({ owner: userId, _id: { $in: lectureIds } });
}

// DELETE /api/lectures/:id
async function deleteLecture(req, res) {
  const lecture = await findOwnedLecture(req.params.id, req.user._id, '_id owner tempAudioPath');
  await deleteLectureData(req.user._id, [lecture]);
  res.json({ success: true, data: { message: 'Lecture deleted', id: lecture.id } });
}

// DELETE /api/lectures
async function deleteAllLectures(req, res) {
  const lectures = await Lecture.find({ owner: req.user._id }).select('_id tempAudioPath');
  await deleteLectureData(req.user._id, lectures);
  res.json({ success: true, data: { message: 'Library cleared', deletedCount: lectures.length } });
}

module.exports = {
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
  deleteAllLectures,
  sanitizeLectureForClient
};
