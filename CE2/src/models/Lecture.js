const mongoose = require('mongoose');
const cleanJson = require('../utils/cleanJson');

const transcriptLineSchema = new mongoose.Schema(
  {
    start: { type: Number, required: true, min: 0 },
    end: { type: Number, required: true, min: 0 },
    speaker: { type: String, trim: true, maxlength: 100 },
    text: { type: String, required: true, maxlength: 2000 },
    keyword: { type: String, trim: true, maxlength: 100 }
  },
  { _id: false }
);

const chapterSchema = new mongoose.Schema(
  {
    startIndex: { type: Number, min: 0 },
    startTime: { type: Number, required: true, min: 0 },
    endTime: { type: Number, required: true, min: 0 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    keyword: { type: String, trim: true, maxlength: 100 }
  },
  { _id: false }
);

const summarySchema = new mongoose.Schema(
  {
    overview: { type: String, trim: true, maxlength: 4000 },
    keyTakeaway: { type: String, trim: true, maxlength: 1000 },
    takeaways: { type: [String], default: [] }
  },
  { _id: false }
);

const insightsSchema = new mongoose.Schema(
  {
    executiveSummary: { type: String, trim: true, maxlength: 3000 },
    difficulty: { type: String, trim: true, maxlength: 40 },
    estimatedStudyMinutes: { type: Number, min: 0 },
    keyConcepts: { type: [String], default: [] }
  },
  { _id: false }
);

const keyMomentSchema = new mongoose.Schema(
  {
    timestamp: { type: Number, required: true, min: 0 },
    speaker: { type: String, trim: true, maxlength: 100 },
    quote: { type: String, required: true, trim: true, maxlength: 1000 },
    significance: { type: String, required: true, trim: true, maxlength: 1000 }
  },
  { _id: false }
);

const recommendationSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 600 },
    topic: { type: String, trim: true, maxlength: 100 },
    type: { type: String, trim: true, maxlength: 60 }
  },
  { _id: false }
);

const quizQuestionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true, maxlength: 60 },
    question: { type: String, required: true, trim: true, maxlength: 1000 },
    options: {
      type: [String],
      required: true,
      validate: [(opts) => Array.isArray(opts) && opts.length === 4, 'Each quiz question must have 4 options']
    },
    correctAnswer: { type: String, required: true, trim: true, maxlength: 300 },
    explanation: { type: String, required: true, trim: true, maxlength: 1500 },
    timestamp: { type: Number, required: true, min: 0 },
    chapter: { type: String, trim: true, maxlength: 200 },
    quote: { type: String, trim: true, maxlength: 1000 }
  },
  { _id: false }
);

const flashcardSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true, maxlength: 60 },
    front: { type: String, required: true, trim: true, maxlength: 500 },
    back: { type: String, required: true, trim: true, maxlength: 1000 },
    tag: { type: String, trim: true, maxlength: 80 },
    timestamp: { type: Number, min: 0, default: 0 }
  },
  { _id: false }
);

const lectureSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    title: {
      type: String,
      required: [true, 'Lecture title is required'],
      trim: true,
      maxlength: [200, 'Title must be at most 200 characters']
    },
    type: {
      type: String,
      enum: { values: ['video', 'audio', 'youtube'], message: 'Type must be video, audio or youtube' },
      required: [true, 'Media type is required']
    },
    ytId: {
      type: String,
      match: [/^[A-Za-z0-9_-]{6,20}$/, 'Invalid YouTube video id'],
      required: [function requiresYtId() { return this.type === 'youtube'; }, 'YouTube lectures need a ytId']
    },
    mediaUrl: {
      type: String,
      trim: true,
      maxlength: 2000,
      match: [/^https?:\/\//i, 'Media URL must start with http:// or https://']
    },
    sourceUrl: {
      type: String,
      trim: true,
      maxlength: 2000
    },
    duration: {
      type: Number,
      required: [true, 'Duration is required'],
      min: [0, 'Duration cannot be negative']
    },
    genre: { type: String, trim: true, maxlength: 60 },
    status: {
      type: String,
      enum: ['processing', 'ready', 'failed'],
      default: 'ready',
      index: true
    },
    processingStep: {
      type: String,
      default: 'ready',
      maxlength: 60
    },
    processingProgress: {
      type: Number,
      min: 0,
      max: 100,
      default: 100
    },
    failedStep: {
      type: String,
      maxlength: 60,
      default: null
    },
    errorMessage: {
      type: String,
      maxlength: 1000,
      default: null
    },
    lines: {
      type: [transcriptLineSchema],
      default: [],
      validate: [(lines) => lines.length <= 5000, 'A transcript can have at most 5000 lines']
    },
    chapters: {
      type: [chapterSchema],
      default: [],
      validate: [(chapters) => chapters.length <= 500, 'A lecture can have at most 500 chapters']
    },
    summary: { type: summarySchema, default: null },
    insights: { type: insightsSchema, default: null },
    keyMoments: { type: [keyMomentSchema], default: [] },
    recommendations: { type: [recommendationSchema], default: [] },
    quizQuestions: { type: [quizQuestionSchema], default: [] },
    flashcards: { type: [flashcardSchema], default: [] },
    processedAt: { type: Date, default: null },
    // Retained temporarily only while an uploaded-audio job is processing or failed (for Retry)
    tempAudioPath: { type: String, select: false, default: null },
    tempAudioMimeType: { type: String, select: false, default: null },
    bestScore: { type: Number, min: 0, max: 100, default: null },
    legacyId: { type: String, maxlength: 100 }
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        cleanJson(doc, ret);
        delete ret.tempAudioPath;
        delete ret.tempAudioMimeType;
        return ret;
      }
    }
  }
);

lectureSchema.index({ owner: 1, createdAt: -1 });
lectureSchema.index(
  { owner: 1, legacyId: 1 },
  { unique: true, partialFilterExpression: { legacyId: { $type: 'string' } } }
);

module.exports = mongoose.model('Lecture', lectureSchema);
