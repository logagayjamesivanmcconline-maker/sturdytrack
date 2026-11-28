/* Entry point:  npm start  →  http://localhost:3000 */
const app = require('./app');
const config = require('./config');
const { pool } = require('./db');
const { ensureSchema } = require('./schema');

async function main() {
  try {
    await pool.query('SELECT 1');
    console.log(`✔ Connected to MySQL database "${config.db.database}" on ${config.db.host}:${config.db.port}`);
  } catch (err) {
    console.error(`✘ Could not connect to MySQL (${err.code || err.message}).`);
    console.error('  1) Start MySQL in XAMPP   2) Run database/studytrack_full_setup.sql   3) Check the DB_* values in .env');
    process.exit(1);
  }

  try {
    await ensureSchema();          // adds the file-upload columns to an older database automatically
  } catch (err) {
    console.error('✘ Could not upgrade the database:', err.message);
    process.exit(1);
  }

  const server = app.listen(config.port, () => {
    console.log(`✔ StudyTrack is running:  http://localhost:${config.port}`);
    console.log(`  API base URL:           http://localhost:${config.port}/api/v1`);
  });

  const stop = () => server.close(() => pool.end().then(() => process.exit(0)));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main();
