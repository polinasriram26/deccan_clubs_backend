const rateLimit = require("express-rate-limit");
const RedisStore = require("rate-limit-redis");
const redis = require("./config/redis");

const limiter = rateLimit({
  store: new RedisStore({
    sendCommand: (...args) => redis.call(...args),
  }),
  windowMs: 1 * 60 * 1000,
  max: 100,
});

app.use(limiter);