const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createGeminiService, withBackoff } = require('../src/services/geminiService');

function sampleTranscriptResponse(overrides = {}) {
  return {
    title: 'Intro to Neural Networks',
    detectedDurationSeconds: 120,
    language: 'en',
    lines: [
      { start: 0, end: 15, speaker: 'Lecturer', text: 'A neuron computes a weighted sum of its inputs.', keyword: 'weighted sum' },
      { start: 15, end: 35, speaker: 'Lecturer', text: 'Activation functions like ReLU introduce nonlinearity.', keyword: 'ReLU' },
      { start: 35, end: 60, speaker: 'Lecturer', text: 'Backpropagation applies the chain rule to update weights.', keyword: 'backpropagation' }
    ],
    ...overrides
  };
}

function sampleStudyKitResponse(overrides = {}) {
  return {
    chapters: [
      { title: 'Perceptrons & Weights', startTime: 0, endTime: 35, keyword: 'weighted sum', startIndex: 0 },
      { title: 'Backpropagation', startTime: 35, endTime: 60, keyword: 'backpropagation', startIndex: 2 }
    ],
    summary: {
      overview: 'This lecture introduces artificial neurons, nonlinear activations, and gradient-based learning.',
      keyTakeaway: 'Nonlinearity and the chain rule allow neural networks to learn complex functions.',
      takeaways: [
        'Neurons compute weighted sums plus bias.',
        'ReLU introduces nonlinearity.',
        'Backpropagation computes gradients via the chain rule.'
      ]
    },
    insights: {
      executiveSummary: 'A clear foundation in forward and backward passes.',
      difficulty: 'Beginner',
      estimatedStudyMinutes: 10,
      keyConcepts: ['Perceptron', 'ReLU', 'Backpropagation']
    },
    keyMoments: [
      {
        timestamp: 35,
        speaker: 'Lecturer',
        quote: 'Backpropagation applies the chain rule to update weights.',
        significance: 'Core learning rule for multi-layer networks.'
      }
    ],
    recommendations: [
      {
        title: 'Chain Rule Walkthrough',
        description: 'Trace a two-layer gradient step by hand.',
        topic: 'Backpropagation',
        type: 'Practice Drill'
      }
    ],
    quizQuestions: [
      {
        question: 'Which mathematical rule does backpropagation use to compute weight gradients?',
        options: ['Chain rule', 'Bayes theorem', 'Fourier transform', 'Euclidean division'],
        correctAnswer: 'Chain rule',
        explanation: 'The lecturer explains at 0:35 that backpropagation applies the chain rule.',
        timestamp: 35,
        chapter: 'Backpropagation',
        quote: 'Backpropagation applies the chain rule to update weights.'
      },
      {
        question: 'Why are activation functions like ReLU used in neural networks?',
        options: ['To introduce nonlinearity', 'To sort training labels', 'To compress audio files', 'To eliminate biases'],
        correctAnswer: 'To introduce nonlinearity',
        explanation: 'At 0:15, ReLU is highlighted as the source of nonlinearity.',
        timestamp: 15,
        chapter: 'Perceptrons & Weights',
        quote: 'Activation functions like ReLU introduce nonlinearity.'
      }
    ],
    flashcards: [
      {
        front: 'What is the role of ReLU in a neural network?',
        back: 'It introduces nonlinearity so layers do not collapse into a single linear transform.',
        tag: 'ReLU',
        timestamp: 15
      }
    ],
    ...overrides
  };
}

describe('geminiService (mocked GenAI client)', () => {
  it('transcribes a YouTube URL by passing fileData.fileUri directly to Gemini', async () => {
    const calls = [];
    const mockClient = {
      models: {
        async generateContent(req) {
          calls.push(req);
          return { text: JSON.stringify(sampleTranscriptResponse()) };
        }
      }
    };

    const service = createGeminiService({ client: mockClient, sleep: async () => {} });
    const result = await service.transcribeMedia({
      sourceType: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=abc123XYZ',
      titleHint: 'Neural Nets'
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].contents[0].parts[0].fileData.fileUri, 'https://www.youtube.com/watch?v=abc123XYZ');
    assert.equal(result.lines.length, 3);
    assert.equal(result.detectedDurationSeconds, 120);
  });

  it('transcribes an uploaded audio file via inlineData', async () => {
    const tmpFile = path.join(os.tmpdir(), `momento_test_${Date.now()}.mp3`);
    await fs.writeFile(tmpFile, Buffer.from('fake-mp3-bytes'));

    const calls = [];
    const mockClient = {
      models: {
        async generateContent(req) {
          calls.push(req);
          return { text: JSON.stringify(sampleTranscriptResponse()) };
        }
      }
    };

    try {
      const service = createGeminiService({ client: mockClient, sleep: async () => {} });
      const result = await service.transcribeMedia({
        sourceType: 'audio',
        filePath: tmpFile,
        mimeType: 'audio/mp3'
      });

      assert.equal(calls.length, 1);
      assert.equal(calls[0].contents[0].parts[0].inlineData.mimeType, 'audio/mp3');
      assert.equal(result.lines[0].speaker, 'Lecturer');
    } finally {
      await fs.unlink(tmpFile).catch(() => {});
    }
  });

  it('rejects recordings exceeding maxDurationSeconds', async () => {
    const mockClient = {
      models: {
        async generateContent() {
          return { text: JSON.stringify(sampleTranscriptResponse({ detectedDurationSeconds: 5000 })) };
        }
      }
    };

    const service = createGeminiService({
      client: mockClient,
      maxDurationSeconds: 3600,
      sleep: async () => {}
    });

    await assert.rejects(
      () => service.transcribeMedia({ sourceType: 'youtube', youtubeUrl: 'https://www.youtube.com/watch?v=tooLong123' }),
      (err) => err.statusCode === 400 && /too long|exceeding/i.test(err.message)
    );
  });

  it('maps private or unavailable YouTube errors to a clear 422 message', async () => {
    const mockClient = {
      models: {
        async generateContent() {
          throw new Error('Requested YouTube video is private or unavailable');
        }
      }
    };

    const service = createGeminiService({ client: mockClient, sleep: async () => {} });
    await assert.rejects(
      () => service.transcribeMedia({ sourceType: 'youtube', youtubeUrl: 'https://www.youtube.com/watch?v=priv12345' }),
      (err) => err.statusCode === 422 && /private|unavailable/i.test(err.message)
    );
  });

  it('validates study kit JSON and retries once if the first response fails schema validation', async () => {
    let attempt = 0;
    const mockClient = {
      models: {
        async generateContent() {
          attempt += 1;
          if (attempt === 1) {
            // Invalid: quiz question only has 2 options instead of 4
            return {
              text: JSON.stringify(sampleStudyKitResponse({
                quizQuestions: [{
                  question: 'Bad Q?',
                  options: ['A', 'B'],
                  correctAnswer: 'A',
                  explanation: 'Exp',
                  timestamp: 5,
                  chapter: 'Intro',
                  quote: 'Quote'
                }]
              }))
            };
          }
          return { text: JSON.stringify(sampleStudyKitResponse()) };
        }
      }
    };

    const service = createGeminiService({ client: mockClient, sleep: async () => {} });
    const kit = await service.generateStudyKit({
      title: 'Intro to Neural Networks',
      duration: 120,
      lines: sampleTranscriptResponse().lines
    });

    assert.equal(attempt, 2);
    assert.equal(kit.chapters.length, 2);
    assert.equal(kit.quizQuestions.length, 2);
    assert.equal(kit.quizQuestions[0].id, 'q_1');
    assert.equal(kit.quizQuestions[0].options.length, 4);
    assert.equal(kit.flashcards[0].id, 'fc_0');
  });

  it('fails with 502 if study kit validation fails on both initial call and retry', async () => {
    let attempt = 0;
    const mockClient = {
      models: {
        async generateContent() {
          attempt += 1;
          return { text: '{broken-json' };
        }
      }
    };

    const service = createGeminiService({ client: mockClient, sleep: async () => {} });
    await assert.rejects(
      () => service.generateStudyKit({ title: 'Broken', duration: 60, lines: sampleTranscriptResponse().lines }),
      (err) => err.statusCode === 502 && /invalid study kit/i.test(err.message)
    );
    assert.equal(attempt, 2);
  });

  it('backs off and retries 3 times with growing delays on Gemini 429 and 503 errors', async () => {
    const delays429 = [];
    let calls429 = 0;

    const result = await withBackoff(
      async () => {
        calls429 += 1;
        if (calls429 < 4) {
          const err = new Error('RESOURCE_EXHAUSTED: 429 Too Many Requests');
          err.status = 429;
          throw err;
        }
        return 'ok';
      },
      {
        retryDelaysMs: [5000, 15000, 30000],
        sleep: async (ms) => { delays429.push(ms); }
      }
    );

    assert.equal(result, 'ok');
    assert.equal(calls429, 4);
    assert.equal(delays429.length, 3);
    assert.ok(delays429[0] >= 5000 && delays429[1] >= 15000 && delays429[2] >= 30000);

    // Exhausted 503 throws clear 503 overloaded error
    const delays503 = [];
    await assert.rejects(
      () => withBackoff(
        async () => {
          const err = new Error('503 UNAVAILABLE: This model is currently experiencing high demand.');
          err.status = 503;
          throw err;
        },
        {
          retryDelaysMs: [5000, 15000, 30000],
          sleep: async (ms) => { delays503.push(ms); }
        }
      ),
      (err) => err.statusCode === 503 && /overloaded|high demand/i.test(err.message)
    );
    assert.equal(delays503.length, 3);
  });

  it('never masks model-not-found (404), invalid API key, or network errors as YouTube private', async () => {
    // 1. Model not found (404) on YouTube source
    const notFoundClient = {
      models: {
        async generateContent() {
          const err = new Error('models/gemini-2.5-flash is not found for API version v1');
          err.status = 404;
          throw err;
        }
      }
    };
    const svc1 = createGeminiService({ client: notFoundClient, fallbackModel: '', sleep: async () => {} });
    await assert.rejects(
      () => svc1.transcribeMedia({ sourceType: 'youtube', youtubeUrl: 'https://www.youtube.com/watch?v=l8_fZPHasdo' }),
      (err) => err.statusCode === 502 && /model.*not found/i.test(err.message) && !/private/i.test(err.message)
    );

    // 2. Invalid API key
    const badKeyClient = {
      models: {
        async generateContent() {
          const err = new Error('API_KEY_INVALID: API key not valid.');
          err.status = 400;
          throw err;
        }
      }
    };
    const svc2 = createGeminiService({ client: badKeyClient, fallbackModel: 'gemini-flash-latest', sleep: async () => {} });
    await assert.rejects(
      () => svc2.transcribeMedia({ sourceType: 'youtube', youtubeUrl: 'https://www.youtube.com/watch?v=l8_fZPHasdo' }),
      (err) => err.statusCode === 502 && /API key is invalid/i.test(err.message)
    );

    // 3. Network failure
    const netClient = {
      models: {
        async generateContent() {
          throw new Error('fetch failed: ECONNRESET');
        }
      }
    };
    const svc3 = createGeminiService({ client: netClient, fallbackModel: '', sleep: async () => {} });
    await assert.rejects(
      () => svc3.transcribeMedia({ sourceType: 'youtube', youtubeUrl: 'https://www.youtube.com/watch?v=l8_fZPHasdo' }),
      (err) => err.statusCode === 502 && /Network failure/i.test(err.message)
    );
  });

  it('falls back to GEMINI_FALLBACK_MODEL when the primary model keeps failing', async () => {
    const modelsTried = [];
    const mockClient = {
      models: {
        async generateContent(req) {
          modelsTried.push(req.model);
          if (req.model === 'gemini-flash-lite-latest') {
            const err = new Error('503 UNAVAILABLE: high demand');
            err.status = 503;
            throw err;
          }
          return { text: JSON.stringify(sampleTranscriptResponse()) };
        }
      }
    };

    const service = createGeminiService({
      client: mockClient,
      model: 'gemini-flash-lite-latest',
      fallbackModel: 'gemini-flash-latest',
      retryDelaysMs: [10, 20, 30],
      sleep: async () => {}
    });

    const res = await service.transcribeMedia({
      sourceType: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=l8_fZPHasdo'
    });

    assert.equal(res.lines.length, 3);
    // 4 attempts on primary + 1 successful call on fallback
    assert.deepEqual(modelsTried, [
      'gemini-flash-lite-latest',
      'gemini-flash-lite-latest',
      'gemini-flash-lite-latest',
      'gemini-flash-lite-latest',
      'gemini-flash-latest'
    ]);
  });
});
