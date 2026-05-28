// middlewares/errorLogger.js
const {mainDbPool} = require('../db');

const errorLogger = async (err, req, res, next) => {
  try {
    const logData = {
      method: req.method,
      url: req.originalUrl,
      user_id: req.user ? req.user.id : null,
      status: res.statusCode,
      body: JSON.stringify(req.body || {}),
      query: JSON.stringify(req.query || {}),
      error_message: err.message,
      stack: err.stack,
      user_type: err.user_type || null
    };

    await mainDbPool.query(
      `INSERT INTO api_error_logs 
      (method, url, user_id, status, body, query, error_message, stack,user_type) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?,?)`,
      [
        logData.method,
        logData.url,
        logData.user_id,
        logData.status,
        logData.body,
        logData.query,
        logData.error_message,
        logData.stack,
         logData.user_type,
      ]
    );
  } catch (logErr) {
    console.error("Failed to log error:", logErr.message);
  }

  return res.status(500).json({
    success: false,
    message: "Something went wrong",
  });
};

module.exports = errorLogger;
