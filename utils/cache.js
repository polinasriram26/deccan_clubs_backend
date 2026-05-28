const redis = require("../config/redis");

const DEFAULT_TTL = 60 * 5; // 5 min

// GET from cache
const getCache = async (key) => {
  const data = await redis.get(key);
  return data ? JSON.parse(data) : null;
};

// SET cache
const setCache = async (key, value, ttl = DEFAULT_TTL) => {
  await redis.set(key, JSON.stringify(value), "EX", ttl);
};

// DELETE cache
const deleteCache = async (key) => {
  await redis.del(key);
};

module.exports = {
  getCache,
  setCache,
  deleteCache,
};