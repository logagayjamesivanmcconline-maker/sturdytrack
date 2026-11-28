/* Small database upgrades that run every time the server starts (safe to repeat).
   The file-upload feature needs three extra columns on `submissions`. Adding them here means nobody has to
   remember to run database/assignment_submissions_migration.sql by hand - without them, deleting an assignment
   (and loading submissions) fails with "Something went wrong on the server". */
const { query } = require('./db');

const SUBMISSION_FILE_COLUMNS = [
  ['file_name',   'VARCHAR(255) NULL AFTER submitted_at'],
  ['stored_file', 'VARCHAR(64)  NULL AFTER file_name'],
  ['mime_type',   'VARCHAR(120) NULL AFTER stored_file']
];

async function ensureSchema() {
  const existing = await query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'submissions'`);
  const have = new Set(existing.map(r => String(r.COLUMN_NAME).toLowerCase()));

  for (const [name, definition] of SUBMISSION_FILE_COLUMNS) {
    if (!have.has(name)) {
      await query(`ALTER TABLE submissions ADD COLUMN ${name} ${definition}`);
      console.log(`✔ Database upgraded: added submissions.${name}`);
    }
  }
}

module.exports = { ensureSchema };
