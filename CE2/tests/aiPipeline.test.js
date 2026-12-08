const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { startTestServer, signUpUser } = require('./helpers');
const Lecture = require('../src/models/Lecture');
const User = require('../src/models/User');
const { createLectureProcessor, setProcessorDeps, waitForLectureJob } = require('../src/services/lectureProcessor');
const defaultGemini = require('../src/services/geminiService');
const defaultMedia = require('../src/services/mediaService');
const { config } = require('../src/config/env');

function buildMockGemini({ failFirst = false } = {}) {
  let failedOnce = false;
  return {
    async transcribeMedia(source) {
      if (failFirst && !failedOnce) {
        failedOnce = true;
        const err = new Error('Temporary Gemini 429 failure');
        err.statusCode = 429;
        throw err;
      }
      return {
        title: source.titleHint || 'Mocked Lecture Title',
        detectedDurationSeconds: 180,
        language: 'en',
        lines: [
          { start: 0, end: 40, speaker: 'Prof. Ada', text: 'Recursion solves problems by calling itself.', keyword: 'recursion' },
          { start: 40, end: 90, speaker: 'Prof. Ada', text: 'Every recursive function needs a base case.', keyword: 'base case' },
          { start: 90, end: 180, speaker: 'Prof. Ada', text: 'Memoization caches repeated subproblem results.', keyword: 'memoization' }
        ]
      };
    },
    async generateStudyKit() {
      return {
        chapters: [
          { title: 'Recursion Basics', startTime: 0, endTime: 90, keyword: 'recursion', startIndex: 0 },
          { title: 'Memoization', startTime: 90, endTime: 180, keyword: 'memoization', startIndex: 2 }
        ],
        summary: {
          overview: 'Covers recursion, base cases, and memoization.',
          keyTakeaway: 'Base cases terminate recursion while memoization avoids redundant work.',
          takeaways: ['Define a base case first.', 'Use memoization for overlapping subproblems.']
        },
        insights: {
          executiveSummary: 'Concise introduction to recursive algorithms.',
          difficulty: 'Intermediate',
          estimatedStudyMinutes: 8,
          keyConcepts: ['Recursion', 'Base Case', 'Memoization']
        },
        keyMoments: [
          {
            timestamp: 40,
            speaker: 'Prof. Ada',
            quote: 'Every recursive function needs a base case.',
            significance: 'Prevents infinite recursion.'
          }
        ],
        recommendations: [
          {
            title: 'Base Case Drill',
            description: 'Identify base cases in tree traversals.',
            topic: 'Recursion Basics',
            type: 'Practice Drill'
          }
        ],
        quizQuestions: [
          {
            id: 'q_1',
            question: 'What prevents infinite recursion?',
            options: ['A base case', 'A global loop', 'A pointer cast', 'A CSS reset'],
            correctAnswer: 'A base case',
            explanation: 'Discussed at 0:40: every recursive function needs a base case.',
            timestamp: 40,
            chapter: 'Recursion Basics',
            quote: 'Every recursive function needs a base case.'
          },
          {
            id: 'q_2',
            question: 'What technique caches repeated subproblem results?',
            options: ['Memoization', 'Minification', 'Serialization', 'Tokenization'],
            correctAnswer: 'Memoization',
            explanation: 'Discussed at 1:30: memoization caches repeated subproblems.',
            timestamp: 90,
            chapter: 'Memoization',
            quote: 'Memoization caches repeated subproblem results.'
          }
        ],
        flashcards: [
          {
            id: 'fc_0',
            front: 'Why is a base case essential in recursion?',
            back: 'It stops further recursive calls and terminates execution.',
            tag: 'Base Case',
            timestamp: 40
          }
        ]
      };
    }
  };
}

describe('Async AI pipeline, quota & server-side quiz grading', () => {
  let server;
  let api;
  let owner;

  before(async () => {
    server = await startTestServer();
    api = server.api;
    owner = await signUpUser(api);
  });
  after(async () => {
    setProcessorDeps({ gemini: defaultGemini, media: defaultMedia });
    await server.stop();
  });

  it('GET /api/lectures/quota returns user daily quota', async () => {
    const res = await api.get('/api/lectures/quota').set('Authorization', owner.auth);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.used, 0);
    assert.equal(res.body.data.limit, config.dailyProcessingLimit);
    assert.equal(res.body.data.remaining, config.dailyProcessingLimit);
  });

  it('POST /api/lectures/upload accepts extracted audio, returns 202 processing, and rejects invalid/too-long media', async () => {
    // Reject non-audio upload
    const badType = await api
      .post('/api/lectures/upload')
      .set('Authorization', owner.auth)
      .attach('audio', Buffer.from('hello'), { filename: 'notes.txt', contentType: 'text/plain' });
    assert.equal(badType.status, 400);

    // Reject over-duration upload
    const tooLong = await api
      .post('/api/lectures/upload')
      .set('Authorization', owner.auth)
      .field('duration', String(config.maxVideoDurationSeconds + 60))
      .attach('audio', Buffer.from('fake-mp3'), { filename: 'long.mp3', contentType: 'audio/mp3' });
    assert.equal(tooLong.status, 400);

    // Valid compressed audio upload returns 202 processing
    setProcessorDeps({
      gemini: buildMockGemini(),
      media: defaultMedia
    });

    const okUpload = await api
      .post('/api/lectures/upload')
      .set('Authorization', owner.auth)
      .field('title', 'Recursion Lecture')
      .field('type', 'video')
      .field('duration', '180')
      .attach('audio', Buffer.from('fake-mp3-data'), { filename: 'recursion.mp3', contentType: 'audio/mp3' });

    assert.equal(okUpload.status, 202);
    assert.equal(okUpload.body.data.lecture.status, 'processing');
    assert.equal(okUpload.body.data.lecture.title, 'Recursion Lecture');
    assert.equal(okUpload.body.data.quota.used, 1);

    const lectureWithTemp = await Lecture.findById(okUpload.body.data.lecture.id).select('+tempAudioPath');
    const tempPath = lectureWithTemp.tempAudioPath;
    assert.ok(tempPath && fs.existsSync(tempPath));

    await waitForLectureJob(lectureWithTemp._id);

    const readyRes = await api.get(`/api/lectures/${lectureWithTemp.id}`).set('Authorization', owner.auth);
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.body.data.status, 'ready');
    assert.equal(readyRes.body.data.lines.length, 3);
    assert.equal(readyRes.body.data.chapters.length, 2);
    assert.equal(readyRes.body.data.quizQuestions.length, 2);
    // Correct answers must NOT be exposed in GET /lectures/:id
    assert.equal(readyRes.body.data.quizQuestions[0].correctAnswer, undefined);
    assert.equal(readyRes.body.data.quizQuestions[0].explanation, undefined);
    assert.equal(fs.existsSync(tempPath), false, 'tempAudioPath should be deleted after success');

    // Server-side quiz check & grading against stored answers
    const checkWrong = await api
      .post(`/api/lectures/${lectureWithTemp.id}/quiz-check`)
      .set('Authorization', owner.auth)
      .send({ questionId: 'q_1', selectedAnswer: 'A global loop' });
    assert.equal(checkWrong.status, 200);
    assert.equal(checkWrong.body.data.isCorrect, false);
    assert.equal(checkWrong.body.data.correctAnswer, 'A base case');
    assert.equal(checkWrong.body.data.timestamp, 40);

    const attemptRes = await api
      .post(`/api/lectures/${lectureWithTemp.id}/quiz-attempts`)
      .set('Authorization', owner.auth)
      .send({
        answers: [
          // Even if a client sends a fake correctAnswer, server grades against MongoDB
          { questionId: 'q_1', selectedAnswer: 'A base case', correctAnswer: 'wrong-override' },
          { questionId: 'q_2', selectedAnswer: 'Minification', correctAnswer: 'Minification' }
        ]
      });
    assert.equal(attemptRes.status, 201);
    assert.equal(attemptRes.body.data.attempt.score, 1);
    assert.equal(attemptRes.body.data.attempt.totalQuestions, 2);
    assert.equal(attemptRes.body.data.attempt.percentage, 50);
    assert.equal(attemptRes.body.data.bestScore, 50);
  });

  it('handles YouTube and direct link async jobs, failure, and retry', async () => {
    const user2 = await signUpUser(api);

    // Blocks private URLs (SSRF guard)
    const ssrfRes = await api
      .post('/api/lectures/from-link')
      .set('Authorization', user2.auth)
      .send({ url: 'http://127.0.0.1:5050/secret.mp4' });
    assert.equal(ssrfRes.status, 400);

    setProcessorDeps({
      gemini: buildMockGemini({ failFirst: true }),
      media: {
        normalizeYouTubeUrl: (id) => `https://www.youtube.com/watch?v=${id}`,
        async fetchYouTubeMetadata() { return { title: 'YouTube Recursion Talk', authorName: 'MIT' }; },
        async safeUnlink() {}
      }
    });

    // YouTube link
    const ytRes = await api
      .post('/api/lectures/from-link')
      .set('Authorization', user2.auth)
      .send({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    assert.equal(ytRes.status, 202);
    assert.equal(ytRes.body.data.lecture.type, 'youtube');
    assert.equal(ytRes.body.data.lecture.ytId, 'dQw4w9WgXcQ');

    // First run fails -> status: 'failed'
    await waitForLectureJob(ytRes.body.data.lecture.id);
    const failedStatus = await api.get(`/api/lectures/${ytRes.body.data.lecture.id}/status`).set('Authorization', user2.auth);
    assert.equal(failedStatus.status, 200);
    assert.equal(failedStatus.body.data.status, 'failed');
    assert.equal(failedStatus.body.data.failedStep, 'transcribing');
    assert.match(failedStatus.body.data.errorMessage, /429/);

    // Retry succeeds
    const retryRes = await api.post(`/api/lectures/${ytRes.body.data.lecture.id}/retry`).set('Authorization', user2.auth);
    assert.equal(retryRes.status, 202);
    await waitForLectureJob(ytRes.body.data.lecture.id);

    const readyYt = await api.get(`/api/lectures/${ytRes.body.data.lecture.id}`).set('Authorization', user2.auth);
    assert.equal(readyYt.status, 200);
    assert.equal(readyYt.body.data.status, 'ready');
    assert.equal(readyYt.body.data.title, 'YouTube Recursion Talk');

    // Direct video link job
    const directTmpAudio = path.join(os.tmpdir(), `direct_audio_${Date.now()}.mp3`);
    await fsp.writeFile(directTmpAudio, Buffer.from('mp3'));

    const directLecture = await Lecture.create({
      owner: user2.user.id,
      title: 'Direct Video',
      type: 'video',
      mediaUrl: 'https://cdn.example.com/lecture.mp4',
      sourceUrl: 'https://cdn.example.com/lecture.mp4',
      duration: 0,
      status: 'processing',
      processingStep: 'fetching_media'
    });

    const directProcessor = createLectureProcessor({
      gemini: buildMockGemini(),
      media: {
        async downloadAndExtractAudio() {
          return { audioPath: directTmpAudio, mimeType: 'audio/mp3', duration: 180 };
        },
        async safeUnlink(p) { await fsp.unlink(p).catch(() => {}); }
      }
    });

    await directProcessor.runLectureJob(directLecture._id);
    const readyDirect = await Lecture.findById(directLecture._id);
    assert.equal(readyDirect.status, 'ready');
    assert.equal(readyDirect.flashcards.length, 1);
    assert.equal(fs.existsSync(directTmpAudio), false, 'extracted audio should be cleaned up');
  });

  it('enforces the per-user daily processing limit', async () => {
    const user3 = await signUpUser(api);
    const today = new Date().toISOString().slice(0, 10);
    await User.updateOne(
      { _id: user3.user.id },
      { $set: { processingUsage: { date: today, count: config.dailyProcessingLimit } } }
    );

    const blocked = await api
      .post('/api/lectures/from-link')
      .set('Authorization', user3.auth)
      .send({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });

    assert.equal(blocked.status, 429);
    assert.match(blocked.body.message, /Daily AI processing limit/);
  });
});
