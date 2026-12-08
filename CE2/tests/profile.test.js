const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, signUpUser, createLecture } = require('./helpers');
const WatchProgress = require('../src/models/WatchProgress');
const SavedMoment = require('../src/models/SavedMoment');

describe('Profile, Watch Progress & Saved Moments API', () => {
  let server;
  let api;
  let alice;
  let bob;

  before(async () => {
    server = await startTestServer();
    api = server.api;
    alice = await signUpUser(api, { name: 'Alice Profile' });
    bob = await signUpUser(api, { name: 'Bob Other' });
  });
  after(() => server.stop());

  it('requires authentication for profile, watch progress, and moments endpoints', async () => {
    const p = await api.get('/api/progress/profile');
    const w = await api.put('/api/progress/watch/507f1f77bcf86cd799439011').send({ lastPosition: 10 });
    const m = await api.post('/api/lectures/507f1f77bcf86cd799439011/moments').send({ time: 5 });

    assert.equal(p.status, 401);
    assert.equal(w.status, 401);
    assert.equal(m.status, 401);
  });

  it('returns zeros and empty lists for a new user', async () => {
    const res = await api.get('/api/progress/profile').set('Authorization', alice.auth);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.name, 'Alice Profile');
    assert.equal(res.body.data.user.email, alice.user.email);
    assert.ok(res.body.data.user.createdAt);

    assert.deepEqual(res.body.data.stats, {
      lecturesStudied: 0,
      totalStudySeconds: 0,
      quizzesCompleted: 0,
      quizAccuracy: 0,
      momentsSaved: 0,
      currentStreak: 0,
      bestStreak: 0
    });
    assert.equal(res.body.data.continueWatching, null);
    assert.deepEqual(res.body.data.watchHistory, []);
    assert.deepEqual(res.body.data.notes, []);
    assert.deepEqual(res.body.data.savedMoments, []);
  });

  it('tracks watch progress, saved moments, notes, and quiz stats per user with ownership checks', async () => {
    const lec1 = await createLecture(api, alice.auth, { title: 'Lecture One', duration: 100 });
    const lec2 = await createLecture(api, alice.auth, { title: 'Lecture Two', duration: 200 });
    const bobLec = await createLecture(api, bob.auth, { title: 'Bob Secret Lecture', duration: 150 });

    // Ownership checks (403)
    const bobWatch = await api.put(`/api/progress/watch/${lec1.id}`).set('Authorization', bob.auth)
      .send({ lastPosition: 20, secondsDelta: 10 });
    const bobMoment = await api.post(`/api/lectures/${lec1.id}/moments`).set('Authorization', bob.auth)
      .send({ time: 15, label: 'Steal' });
    assert.equal(bobWatch.status, 403);
    assert.equal(bobMoment.status, 403);

    // Bob's own activity must never appear in Alice's profile
    await api.put(`/api/progress/watch/${bobLec.id}`).set('Authorization', bob.auth)
      .send({ lastPosition: 45, secondsDelta: 25 });
    await api.post(`/api/lectures/${bobLec.id}/notes`).set('Authorization', bob.auth)
      .send({ text: 'Bob private note', time: 12 });

    // Validation checks (400)
    const badWatch = await api.put(`/api/progress/watch/${lec1.id}`).set('Authorization', alice.auth)
      .send({ lastPosition: -5 });
    const badMoment = await api.post(`/api/lectures/${lec1.id}/moments`).set('Authorization', alice.auth)
      .send({ time: -1 });
    assert.equal(badWatch.status, 400);
    assert.equal(badMoment.status, 400);

    // Alice watches lec1 then lec2
    const w1 = await api.put(`/api/progress/watch/${lec1.id}`).set('Authorization', alice.auth)
      .send({ lastPosition: 30, secondsDelta: 30 });
    assert.equal(w1.status, 200);
    assert.equal(w1.body.data.secondsWatched, 30);

    const w2 = await api.put(`/api/progress/watch/${lec2.id}`).set('Authorization', alice.auth)
      .send({ lastPosition: 100, secondsDelta: 45 });
    assert.equal(w2.status, 200);
    assert.equal(w2.body.data.secondsWatched, 45);
    assert.equal(w2.body.data.lastPosition, 100);

    // Alice saves moments and notes across lectures
    const m1 = await api.post(`/api/lectures/${lec1.id}/moments`).set('Authorization', alice.auth)
      .send({ time: 18, label: 'Variables intro' });
    assert.equal(m1.status, 201);

    const bobDelMoment = await api.delete(`/api/moments/${m1.body.data.id}`).set('Authorization', bob.auth);
    assert.equal(bobDelMoment.status, 403);

    await api.post(`/api/lectures/${lec1.id}/notes`).set('Authorization', alice.auth)
      .send({ text: 'Memory reference note', time: 12 });
    await api.post(`/api/lectures/${lec2.id}/notes`).set('Authorization', alice.auth)
      .send({ text: 'Array iteration note', time: 65 });

    // Alice completes a quiz (2/3 correct = 67% -> passes streak)
    await api.post(`/api/lectures/${lec1.id}/quiz-attempts`).set('Authorization', alice.auth).send({
      answers: [
        { question: 'Q1', correctAnswer: 'a', selectedAnswer: 'a', timestamp: 0 },
        { question: 'Q2', correctAnswer: 'b', selectedAnswer: 'b', timestamp: 10 },
        { question: 'Q3', correctAnswer: 'c', selectedAnswer: 'x', timestamp: 20 }
      ]
    });

    const profileRes = await api.get('/api/progress/profile').set('Authorization', alice.auth);
    assert.equal(profileRes.status, 200);

    const { stats, continueWatching, watchHistory, notes, savedMoments } = profileRes.body.data;
    assert.equal(stats.lecturesStudied, 2);
    assert.equal(stats.totalStudySeconds, 75);
    assert.equal(stats.quizzesCompleted, 1);
    assert.equal(stats.quizAccuracy, 67);
    assert.equal(stats.momentsSaved, 1);
    assert.equal(stats.currentStreak, 1);
    assert.equal(stats.bestStreak, 1);

    // Most recently watched lecture is lec2
    assert.equal(continueWatching.lectureId, lec2.id);
    assert.equal(continueWatching.progressPct, 50);
    assert.equal(watchHistory.length, 2);

    // Notes across both lectures, none from Bob
    assert.equal(notes.length, 2);
    assert.ok(notes.every((n) => n.text !== 'Bob private note'));
    assert.equal(savedMoments.length, 1);
    assert.equal(savedMoments[0].lectureTitle, 'Lecture One');

    // Deleting lec1 cleans up its WatchProgress and SavedMoment
    await api.delete(`/api/lectures/${lec1.id}`).set('Authorization', alice.auth);
    assert.equal(await WatchProgress.countDocuments({ lecture: lec1.id }), 0);
    assert.equal(await SavedMoment.countDocuments({ lecture: lec1.id }), 0);
  });
});
