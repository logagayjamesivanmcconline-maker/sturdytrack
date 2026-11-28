/* MySQL connection pool (mysql2/promise). All SQL in this project uses "?" placeholders,
   so user input is never concatenated into a query (protects against SQL injection). */
const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  ...config.db,
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true          // DATE / DATETIME come back as plain strings ("2026-10-14"), no timezone surprises
});

/* Run a query and return just the rows */
async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

/* Run several statements as one all-or-nothing transaction */
async function withTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { pool, query, withTransaction };
