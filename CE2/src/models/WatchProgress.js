const mongoose = require('mongoose');
const cleanJson = require('../utils/cleanJson');

const watchProgressSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    lecture: { type: mongoose.Schema.Types.ObjectId, ref: 'Lecture', required: true },
    secondsWatched: { type: Number, default: 0, min: 0 },
    lastPosition: { type: Number, default: 0, min: 0 },
    lastWatchedAt: { type: Date, default: Date.now }
  },
  {
    timestamps: true,
    toJSON: { transform: cleanJson }
  }
);

watchProgressSchema.index({ user: 1, lecture: 1 }, { unique: true });
watchProgressSchema.index({ user: 1, lastWatchedAt: -1 });

module.exports = mongoose.model('WatchProgress', watchProgressSchema);
