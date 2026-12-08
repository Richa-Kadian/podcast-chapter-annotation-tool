const User = require('../models/User');
const { config } = require('../config/env');
const AppError = require('../utils/AppError');

function getUtcDayKey(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

async function getQuotaStatus(userId, limit = config.dailyProcessingLimit) {
  const today = getUtcDayKey();
  const user = await User.findById(userId).select('processingUsage');
  const usage = user?.processingUsage;
  const used = usage && usage.date === today ? usage.count : 0;

  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    date: today,
    maxVideoDurationSeconds: config.maxVideoDurationSeconds
  };
}

async function consumeProcessingQuota(userId, limit = config.dailyProcessingLimit) {
  const today = getUtcDayKey();

  // First try resetting when the stored date is not today (or missing)
  let updated = await User.findOneAndUpdate(
    {
      _id: userId,
      $or: [
        { 'processingUsage.date': { $ne: today } },
        { processingUsage: { $exists: false } }
      ]
    },
    { $set: { processingUsage: { date: today, count: 1 } } },
    { returnDocument: 'after' }
  );

  if (updated) {
    return {
      used: 1,
      limit,
      remaining: Math.max(0, limit - 1),
      date: today
    };
  }

  // Otherwise atomically increment only if count < limit
  updated = await User.findOneAndUpdate(
    {
      _id: userId,
      'processingUsage.date': today,
      'processingUsage.count': { $lt: limit }
    },
    { $inc: { 'processingUsage.count': 1 } },
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new AppError(
      429,
      `Daily AI processing limit (${limit} lectures per day) reached. Your quota resets at 00:00 UTC.`
    );
  }

  const used = updated.processingUsage.count;
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    date: today
  };
}

async function refundProcessingQuota(userId) {
  const today = getUtcDayKey();
  await User.findOneAndUpdate(
    {
      _id: userId,
      'processingUsage.date': today,
      'processingUsage.count': { $gt: 0 }
    },
    { $inc: { 'processingUsage.count': -1 } }
  );
}

module.exports = {
  getUtcDayKey,
  getQuotaStatus,
  consumeProcessingQuota,
  refundProcessingQuota
};
