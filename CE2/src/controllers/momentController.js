const mongoose = require('mongoose');
const SavedMoment = require('../models/SavedMoment');
const AppError = require('../utils/AppError');
const { findOwnedLecture } = require('../services/lectureAccess');

async function findOwnedMoment(momentId, userId) {
  if (!mongoose.isValidObjectId(momentId)) {
    throw new AppError(400, 'Invalid moment id');
  }
  const moment = await SavedMoment.findById(momentId);
  if (!moment) {
    throw new AppError(404, 'Saved moment not found');
  }
  if (!moment.user.equals(userId)) {
    throw new AppError(403, 'You do not have permission to access this saved moment');
  }
  return moment;
}

// GET /api/lectures/:lectureId/moments
async function listMoments(req, res) {
  const lecture = await findOwnedLecture(req.params.lectureId, req.user._id, '_id owner');
  const moments = await SavedMoment.find({ lecture: lecture._id, user: req.user._id }).sort({ time: 1 });
  res.json({ success: true, data: moments });
}

// POST /api/lectures/:lectureId/moments
async function createMoment(req, res) {
  const lecture = await findOwnedLecture(req.params.lectureId, req.user._id, '_id owner');
  const { time, label } = req.body || {};

  const numTime = Number(time);
  if (!Number.isFinite(numTime) || numTime < 0) {
    throw new AppError(400, 'Moment time must be a non-negative number');
  }

  const cleanLabel = typeof label === 'string' && label.trim()
    ? label.trim().slice(0, 200)
    : 'Saved Moment';

  const moment = await SavedMoment.create({
    user: req.user._id,
    lecture: lecture._id,
    time: Number(numTime.toFixed(2)),
    label: cleanLabel
  });

  res.status(201).json({ success: true, data: moment });
}

// DELETE /api/moments/:id
async function deleteMoment(req, res) {
  const moment = await findOwnedMoment(req.params.id, req.user._id);
  await moment.deleteOne();
  res.json({ success: true, data: { message: 'Saved moment deleted', id: moment.id } });
}

module.exports = { listMoments, createMoment, deleteMoment };
