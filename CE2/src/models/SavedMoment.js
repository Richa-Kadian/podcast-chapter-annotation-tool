const mongoose = require('mongoose');
const cleanJson = require('../utils/cleanJson');

const savedMomentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    lecture: { type: mongoose.Schema.Types.ObjectId, ref: 'Lecture', required: true },
    time: { type: Number, required: true, min: 0 },
    label: { type: String, trim: true, maxlength: 200, default: 'Saved Moment' }
  },
  {
    timestamps: true,
    toJSON: { transform: cleanJson }
  }
);

savedMomentSchema.index({ user: 1, createdAt: -1 });
savedMomentSchema.index({ lecture: 1, user: 1, time: 1 });

module.exports = mongoose.model('SavedMoment', savedMomentSchema);
