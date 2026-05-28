require('dotenv').config();
const mysql = require('mysql2');

const mainDbPool = mysql.createPool({
  host: process.env.DB1_HOST,
  user: process.env.DB1_USER,
  password: process.env.DB1_PASSWORD || '',
  database: process.env.DB1_NAME,
  port:process.env.DB1_PORT || 3306,
  waitForConnections: true,
  connectionLimit: process.env.DB1_CONNECTION_LIMIT || 10,
  queueLimit: 0,
  dateStrings: true
}).promise();
mainDbPool.getConnection()
  .then(conn => {
    console.log("✅ SQL DB Connected ");
    conn.release();
  })
  .catch(err => console.error("SQL DB connection failed:", err));

module.exports = { mainDbPool };
