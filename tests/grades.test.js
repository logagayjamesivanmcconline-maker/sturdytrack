/* Unit tests for the pure helpers (no database needed):  npm test */
const test = require('node:test');
const assert = require('node:assert/strict');

const { parseGradeValue, periodValue, semesterFromKey, semesterFromTerm } = require('../src/utils/grades');
const { assignmentStatus, addDays, longDate } = require('../src/utils/dates');
const { isoDate } = require('../src/utils/validate');

test('parseGradeValue accepts college grades', () => {
  assert.deepEqual(parseGradeValue(1.75), { status: 'Graded', gradePoint: 1.75 });
  assert.deepEqual(parseGradeValue('1.12'), { status: 'Graded', gradePoint: 1.12 });
  assert.deepEqual(parseGradeValue('2,5'), { status: 'Graded', gradePoint: 2.5 });
  assert.deepEqual(parseGradeValue(3), { status: 'Graded', gradePoint: 3 });
  assert.deepEqual(parseGradeValue(5), { status: 'Graded', gradePoint: 5 });
});

test('parseGradeValue handles INC, DRP and clearing', () => {
  assert.deepEqual(parseGradeValue('inc'), { status: 'INC', gradePoint: null });
  assert.deepEqual(parseGradeValue('DRP'), { status: 'DRP', gradePoint: null });
  assert.deepEqual(parseGradeValue(null), { clear: true });
  assert.deepEqual(parseGradeValue(''), { clear: true });
});

test('parseGradeValue rejects invalid grades with a 422', () => {
  for (const bad of [0.5, 3.5, 4, 6, 88, 1.234, 'abc', '1.2.3', -1, NaN, {}, [], true]) {
    assert.throws(() => parseGradeValue(bad), err => err.status === 422, `should reject ${JSON.stringify(bad)}`);
  }
});

test('periodValue maps DB columns to client values', () => {
  assert.equal(periodValue('1.75', 'Graded'), 1.75);
  assert.equal(periodValue(null, 'INC'), 'INC');
  assert.equal(periodValue(null, 'DRP'), 'DRP');
  assert.equal(periodValue(null, null), null);
});

test('semesters map between key and school_term', () => {
  assert.equal(semesterFromKey('1st').term, '1st Sem 2026-2027');
  assert.equal(semesterFromTerm('2nd Sem 2026-2027').key, '2nd');
  assert.throws(() => semesterFromKey('3rd'), err => err.status === 422);
});

test('assignmentStatus follows the prototype (reference date 2026-10-10)', () => {
  const ref = '2026-10-10';
  assert.equal(assignmentStatus('2026-10-08', ref), 'Closed');
  assert.equal(assignmentStatus('2026-10-14', ref), 'Due soon');
  assert.equal(assignmentStatus('2026-10-16', ref), 'Upcoming');
  assert.equal(assignmentStatus('2026-10-10', ref), 'Due soon');   // due today is still open
});

test('date helpers', () => {
  assert.equal(addDays('2026-10-30', 3), '2026-11-02');
  assert.equal(longDate('2026-10-14'), 'October 14, 2026');
});

test('isoDate validator rejects impossible dates', () => {
  assert.equal(isoDate({ d: '2026-10-14' }, 'd'), '2026-10-14');
  assert.throws(() => isoDate({ d: '2026-02-30' }, 'd'), err => err.status === 422);
  assert.throws(() => isoDate({ d: '14/10/2026' }, 'd'), err => err.status === 422);
});
