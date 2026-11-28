/* Grade helpers shared by the routes (pure functions – covered by tests/grades.test.js). */
const config = require('../config');
const { unprocessable } = require('./errors');

/* '1st' | '2nd' → { key, label, term }.  Throws 422 for anything else. */
function semesterFromKey(key) {
  const sem = config.semesters.find(s => s.key === key);
  if (!sem) {
    throw unprocessable(`"semester" must be one of: ${config.semesters.map(s => s.key).join(', ')}.`,
      [{ field: 'semester', message: 'invalid semester' }]);
  }
  return sem;
}

function semesterFromTerm(term) {
  return config.semesters.find(s => s.term === term);
}

/* Parse one grade value sent by the client.
     null / ''          → { clear: true }                         (remove the grade)
     'INC' / 'DRP'      → { status: 'INC'|'DRP', gradePoint: null }
     1.00 – 3.00 or 5   → { status: 'Graded', gradePoint: n }      (max 2 decimals)
   Anything else is rejected with 422. */
function parseGradeValue(raw, field = 'grade') {
  const invalid = () => unprocessable(
    `"${field}" must be a grade from 1.00 to 3.00, 5.00, "INC", "DRP", or null to clear it.`,
    [{ field, message: 'invalid grade', received: raw }]
  );

  if (raw === null || raw === undefined) return { clear: true };

  let value = raw;
  if (typeof value === 'string') {
    const t = value.trim().toUpperCase().replace(',', '.');
    if (t === '') return { clear: true };
    if (t === 'INC' || t === 'DRP') return { status: t, gradePoint: null };
    if (!/^\d+(\.\d{1,2})?$/.test(t)) throw invalid();
    value = Number(t);
  }

  if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid();
  if (Math.round(value * 100) / 100 !== value) throw invalid();            // more than 2 decimals
  if ((value >= 1 && value <= 3) || value === 5) return { status: 'Graded', gradePoint: value };
  throw invalid();
}

/* A DB grade column pair → the value the front end uses: number, 'INC', 'DRP' or null */
function periodValue(gradePoint, status) {
  if (status === 'Graded' && gradePoint !== null && gradePoint !== undefined) return Number(gradePoint);
  if (status === 'INC' || status === 'DRP') return status;
  return null;
}

const num = v => (v === null || v === undefined ? null : Number(v));

module.exports = { semesterFromKey, semesterFromTerm, parseGradeValue, periodValue, num };
