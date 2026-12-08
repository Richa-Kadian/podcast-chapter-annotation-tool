const fs = require('fs');
const Lecture = require('../models/Lecture');
const defaultGemini = require('./geminiService');
const defaultMedia = require('./mediaService');
const defaultQuota = require('./quotaService');

function createLectureProcessor({
  gemini = defaultGemini,
  media = defaultMedia,
  quota = defaultQuota
} = {}) {
  const activeJobs = new Map();
  const deps = { gemini, media, quota };

  async function updateProgress(lectureId, fields) {
    return Lecture.findByIdAndUpdate(lectureId, { $set: fields }, { returnDocument: 'after' });
  }

  async function runLectureJob(lectureId, options = {}) {
    const lecture = await Lecture.findById(lectureId).select('+tempAudioPath +tempAudioMimeType');
    if (!lecture) return null;

    let transientAudioToDelete = null;
    let currentStep = 'queued';
    const isUploadedAudio = Boolean(lecture.tempAudioPath) || (lecture.type !== 'youtube' && !lecture.mediaUrl && !lecture.sourceUrl);

    try {
      let audioSource = null;
      let resolvedTitle = lecture.title;
      let durationHint = lecture.duration || 0;

      if (lecture.type === 'youtube') {
        currentStep = 'fetching_media';
        await updateProgress(lectureId, {
          status: 'processing',
          processingStep: 'fetching_media',
          processingProgress: 15,
          failedStep: null,
          errorMessage: null
        });

        const ytMeta = await deps.media.fetchYouTubeMetadata(lecture.ytId, options.mediaOpts);
        if (ytMeta?.title && (!resolvedTitle || resolvedTitle.startsWith('YouTube Lecture'))) {
          resolvedTitle = ytMeta.title;
          await updateProgress(lectureId, { title: resolvedTitle });
        }
        audioSource = {
          sourceType: 'youtube',
          youtubeUrl: lecture.sourceUrl || deps.media.normalizeYouTubeUrl(lecture.ytId),
          titleHint: resolvedTitle
        };
      } else if (lecture.tempAudioPath) {
        currentStep = 'extracting_audio';
        if (!fs.existsSync(lecture.tempAudioPath)) {
          throw new Error('The temporary audio file for this upload is no longer available. Please upload the file again.');
        }
        audioSource = {
          sourceType: 'audio',
          filePath: lecture.tempAudioPath,
          mimeType: lecture.tempAudioMimeType || 'audio/mp3',
          titleHint: resolvedTitle,
          durationHint
        };
      } else if (lecture.mediaUrl || lecture.sourceUrl) {
        currentStep = 'extracting_audio';
        await updateProgress(lectureId, {
          status: 'processing',
          processingStep: 'extracting_audio',
          processingProgress: 20,
          failedStep: null,
          errorMessage: null
        });

        const extracted = await deps.media.downloadAndExtractAudio(
          lecture.mediaUrl || lecture.sourceUrl,
          options.mediaOpts
        );
        transientAudioToDelete = extracted.audioPath;
        durationHint = extracted.duration || durationHint;
        audioSource = {
          sourceType: 'audio',
          filePath: extracted.audioPath,
          mimeType: extracted.mimeType,
          titleHint: resolvedTitle,
          durationHint
        };
      } else {
        throw new Error('No media source found to process this lecture.');
      }

      // Step 1: Timestamped transcript via Gemini
      currentStep = 'transcribing';
      await updateProgress(lectureId, {
        processingStep: 'transcribing',
        processingProgress: 40
      });

      const transcript = await deps.gemini.transcribeMedia(audioSource);
      const finalDuration = Math.max(1, Math.round(transcript.detectedDurationSeconds || durationHint || 60));
      if (transcript.title && (resolvedTitle === 'Web Video Lecture' || resolvedTitle.startsWith('YouTube Lecture'))) {
        resolvedTitle = transcript.title;
      }

      currentStep = 'generating_study_kit';
      await updateProgress(lectureId, {
        title: resolvedTitle,
        duration: finalDuration,
        lines: transcript.lines,
        processingStep: 'generating_study_kit',
        processingProgress: 70
      });

      // Step 2: Structured Study Kit JSON via Gemini (with schema + 1 retry)
      const studyKit = await deps.gemini.generateStudyKit({
        title: resolvedTitle,
        duration: finalDuration,
        lines: transcript.lines
      });

      // Persist everything atomically in MongoDB
      const completed = await Lecture.findByIdAndUpdate(
        lectureId,
        {
          $set: {
            title: resolvedTitle,
            duration: finalDuration,
            lines: transcript.lines,
            chapters: studyKit.chapters,
            summary: studyKit.summary,
            insights: studyKit.insights,
            keyMoments: studyKit.keyMoments,
            recommendations: studyKit.recommendations,
            quizQuestions: studyKit.quizQuestions,
            flashcards: studyKit.flashcards,
            status: 'ready',
            processingStep: 'ready',
            processingProgress: 100,
            failedStep: null,
            errorMessage: null,
            processedAt: new Date(),
            tempAudioPath: null,
            tempAudioMimeType: null
          }
        },
        { returnDocument: 'after' }
      );

      // Clean up uploaded audio file once successfully stored in MongoDB
      if (isUploadedAudio && lecture.tempAudioPath) {
        await deps.media.safeUnlink(lecture.tempAudioPath);
      }

      return completed;
    } catch (err) {
      console.error('[lectureProcessor] Lecture job failed:', {
        lectureId: String(lectureId),
        type: lecture.type,
        step: currentStep,
        statusCode: err?.statusCode || err?.status,
        message: err?.message,
        stack: err?.stack
      });

      // Refund quota only if failure happened before AI transcription succeeded (e.g. bad URL / private video)
      if (err && err.statusCode && err.statusCode < 500 && err.statusCode !== 429) {
        await deps.quota.refundProcessingQuota(lecture.owner).catch(() => {});
      }

      await updateProgress(lectureId, {
        status: 'failed',
        processingStep: 'failed',
        failedStep: currentStep,
        errorMessage: (err && err.message ? err.message : 'Lecture processing failed').slice(0, 1000)
      }).catch(() => {});

      return null;
    } finally {
      if (transientAudioToDelete) {
        await deps.media.safeUnlink(transientAudioToDelete);
      }
      activeJobs.delete(String(lectureId));
    }
  }

  function enqueueLectureJob(lectureId, options = {}) {
    const key = String(lectureId);
    if (activeJobs.has(key)) {
      return activeJobs.get(key);
    }

    const promise = new Promise((resolve) => {
      setImmediate(() => {
        runLectureJob(lectureId, options).then(resolve).catch(() => resolve(null));
      });
    });

    activeJobs.set(key, promise);
    return promise;
  }

  async function waitForLectureJob(lectureId) {
    const job = activeJobs.get(String(lectureId));
    if (job) {
      await job;
    }
    return Lecture.findById(lectureId);
  }

  function setDeps(overrides = {}) {
    if (overrides.gemini) deps.gemini = overrides.gemini;
    if (overrides.media) deps.media = overrides.media;
    if (overrides.quota) deps.quota = overrides.quota;
  }

  return {
    runLectureJob,
    enqueueLectureJob,
    waitForLectureJob,
    setDeps,
    activeJobs
  };
}

const defaultProcessor = createLectureProcessor();

module.exports = {
  createLectureProcessor,
  runLectureJob: (...args) => defaultProcessor.runLectureJob(...args),
  enqueueLectureJob: (...args) => defaultProcessor.enqueueLectureJob(...args),
  waitForLectureJob: (...args) => defaultProcessor.waitForLectureJob(...args),
  setProcessorDeps: (...args) => defaultProcessor.setDeps(...args),
  activeJobs: defaultProcessor.activeJobs
};
