'use strict';

const createChatbotRateLimiter = ({ now = Date.now, maxBuckets = 20_000 } = {}) => {
  const buckets = new Map();
  const provider = [];
  const consumeBucket = (key, limits) => {
    const current = now();
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.minuteStart + 60_000 <= current && bucket.dayStart + 86_400_000 <= current) buckets.delete(bucketKey);
    }
    let bucket = buckets.get(key);
    if (!bucket) {
      if (buckets.size >= maxBuckets) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }
      bucket = { minuteStart: current, minuteCount: 0, dayStart: current, dayCount: 0 };
      buckets.set(key, bucket);
    }
    if (current - bucket.minuteStart >= 60_000) { bucket.minuteStart = current; bucket.minuteCount = 0; }
    if (current - bucket.dayStart >= 86_400_000) { bucket.dayStart = current; bucket.dayCount = 0; }
    if (bucket.minuteCount >= limits.minute || bucket.dayCount >= limits.day) {
      const error = new Error('Chat request limit exceeded.');
      error.statusCode = 429;
      error.code = 'CHATBOT_RATE_LIMITED';
      throw error;
    }
    bucket.minuteCount += 1;
    bucket.dayCount += 1;
  };
  return Object.freeze({
    consume({ key, customer }) {
      consumeBucket(key, customer ? { minute: 10, day: 100 } : { minute: 5, day: 30 });
    },
    consumeSettings({ key }) {
      consumeBucket(`settings:${key}`, { minute: 60, day: 500 });
    },
    consumeProvider() {
      const current = now();
      while (provider.length && provider[0] <= current - 86_400_000) provider.shift();
      const minuteCount = provider.filter((time) => time > current - 60_000).length;
      if (minuteCount >= 10 || provider.length >= 100) {
        const error = new Error('Provider request limit exceeded.');
        error.statusCode = 429;
        error.code = 'CHATBOT_RATE_LIMITED';
        throw error;
      }
      provider.push(current);
    },
    get size() { return buckets.size; },
  });
};

module.exports = { createChatbotRateLimiter };
