/* Grades
     GET    /api/v1/grades                                         list (?semester=1st|2nd|all &studentId= &courseCode= &section=)
     PUT    /api/v1/students/:studentId/grades/:courseCode         save one student's midterm/final (Teacher)   ?semester=1st
     PATCH  /api/v1/courses/:courseCode/grades                     save a whole class sheet in one go (Teacher) ?semester=1st
     DELETE /api/v1/students/:studentId/grades/:courseCode/:period clear one grade (Teacher)                    ?semester=1st

   Reads use the view v_semester_report (the semester grade is calculated by the database function fn_semester_grade).
   Writes call the stored procedure sp_save_grade, which fires the notification triggers. */
const express = require('express');
const config = require('../config');
const { query, withTransaction } = require('../db');
const { authenticate, requireRole, STAFF } = require('../middleware/auth');
const { asyncHandler, notFound, forbidden, badRequest, unprocessable } = require('../utils/errors');
const { bodyObject } = require('../utils/validate');
const { semesterFromKey, semesterFromTerm, parseGradeValue, periodValue, num } = require('../utils/grades');

const router = express.Router();

const MAX_BATCH = 500;

function mapRow(r) {
  const sem = semesterFromTerm(r.school_term);
  return {
    studentId: r.student_id, studentName: r.student_name, section: r.section_name,
    enrollmentId: r.enrollment_id, semester: sem ? sem.key : r.school_term, schoolTerm: r.school_term,
    courseCode: r.course_code, courseName: r.course_name, teacherName: r.teacher_name,
    midterm: periodValue(r.midterm_grade, r.midterm_status),
    final: periodValue(r.final_grade, r.final_status),
    semesterGrade: num(r.semester_grade),
    remarks: r.remarks
  };
}

const REPORT_COLUMNS = `student_id, student_name, section_name, enrollment_id, school_term, course_code, course_name,
  teacher_name, midterm_grade, midterm_status, final_grade, final_status, semester_grade, remarks`;

/* ---- GET /grades -------------------------------------------------------- */
router.get('/grades', authenticate, asyncHandler(async (req, res) => {
  const where = [], params = [];

  /* A student can only ever see their own grades, whatever they put in the URL */
  let studentId = req.query.studentId;
  if (req.user.role === 'Student') {
    if (studentId && studentId !== req.user.studentId) throw forbidden('Students can only view their own grades.');
    studentId = req.user.studentId;
    if (!studentId) return res.json([]);
  }

  if (req.query.semester && req.query.semester !== 'all') {
    where.push('school_term = ?'); params.push(semesterFromKey(req.query.semester).term);
  }
  if (studentId)             { where.push('student_id = ?');   params.push(studentId); }
  if (req.query.courseCode)  { where.push('course_code = ?');  params.push(req.query.courseCode); }
  if (req.query.section)     { where.push('section_name = ?'); params.push(req.query.section); }

  const rows = await query(
    `SELECT ${REPORT_COLUMNS} FROM v_semester_report ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY student_id, course_code, school_term`, params);
  res.json(rows.map(mapRow));
}));

/* ---- helpers for the write endpoints ------------------------------------ */

/* Parse + validate the { midterm, final } part of a request. Only the keys that are present are touched. */
function parseEntry(entry, prefix = '') {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw unprocessable('Each entry must be an object.');
  const out = {};
  for (const key of ['midterm', 'final']) {
    if (key in entry) out[key] = parseGradeValue(entry[key], `${prefix}${key}`);
  }
  if (!Object.keys(out).length) throw badRequest(`${prefix ? prefix + ': ' : ''}send "midterm" and/or "final".`);
  return out;
}

async function assertCourseAllowed(req, courseCode) {
  const [course] = await query('SELECT course_code, teacher_id FROM courses WHERE course_code = ?', [courseCode]);
  if (!course) throw notFound(`Course ${courseCode} was not found.`);
  if (config.enforceCourseOwnership && course.teacher_id !== req.user.teacherId) {
    throw forbidden(`Only the teacher of ${courseCode} can save its grades.`);
  }
  return course;
}

/* Write already-validated periods for one student inside an open transaction */
async function writePeriods(conn, { studentId, courseCode, term, teacherId }, parsed) {
  let saved = 0, cleared = 0;
  for (const [key, period] of [['midterm', 'Midterm'], ['final', 'Final']]) {
    const p = parsed[key];
    if (!p) continue;
    if (p.clear) {
      const [r] = await conn.query(
        `DELETE g FROM grades g JOIN enrollments e ON e.enrollment_id = g.enrollment_id
         WHERE e.student_id = ? AND e.course_code = ? AND e.school_term = ? AND g.grading_period = ?`,
        [studentId, courseCode, term, period]);
      cleared += r.affectedRows;
    } else {
      await conn.query('CALL sp_save_grade(?, ?, ?, ?, ?, ?, ?)',
        [studentId, courseCode, term, period, p.gradePoint, p.status, teacherId]);
      saved++;
    }
  }
  return { saved, cleared };
}

async function readOne(studentId, courseCode, term) {
  const [row] = await query(
    `SELECT ${REPORT_COLUMNS} FROM v_semester_report WHERE student_id = ? AND course_code = ? AND school_term = ?`,
    [studentId, courseCode, term]);
  return row ? mapRow(row) : null;
}

/* ---- PUT /students/:studentId/grades/:courseCode ------------------------ */
router.put('/students/:studentId/grades/:courseCode', authenticate, requireRole('Teacher'), asyncHandler(async (req, res) => {
  const { studentId, courseCode } = req.params;
  const sem = semesterFromKey(req.query.semester || '1st');
  const parsed = parseEntry(bodyObject(req));

  const [student] = await query('SELECT student_id FROM students WHERE student_id = ?', [studentId]);
  if (!student) throw notFound(`Student ${studentId} was not found.`);
  await assertCourseAllowed(req, courseCode);

  const result = await withTransaction(conn =>
    writePeriods(conn, { studentId, courseCode, term: sem.term, teacherId: req.user.teacherId }, parsed));

  const grade = await readOne(studentId, courseCode, sem.term);
  res.json({ ...result, grade: grade || { studentId, courseCode, semester: sem.key, midterm: null, final: null, semesterGrade: null, remarks: 'Not graded' } });
}));

/* ---- PATCH /courses/:courseCode/grades  (whole class sheet) -------------- */
router.patch('/courses/:courseCode/grades', authenticate, requireRole('Teacher'), asyncHandler(async (req, res) => {
  const { courseCode } = req.params;
  const sem = semesterFromKey(req.query.semester || '1st');
  const body = bodyObject(req);

  if (!Array.isArray(body.entries) || !body.entries.length) throw badRequest('"entries" must be a non-empty array of { studentId, midterm, final }.');
  if (body.entries.length > MAX_BATCH) throw unprocessable(`At most ${MAX_BATCH} entries per request.`);

  /* Validate everything first, so a typo in row 30 cannot leave rows 1–29 half-saved */
  const parsedEntries = body.entries.map((e, i) => {
    if (!e || typeof e.studentId !== 'string' || !e.studentId) throw unprocessable(`entries[${i}].studentId is required.`);
    return { studentId: e.studentId, parsed: parseEntry(e, `entries[${i}].`) };
  });

  await assertCourseAllowed(req, courseCode);

  const ids = [...new Set(parsedEntries.map(e => e.studentId))];
  const found = await query('SELECT student_id FROM students WHERE student_id IN (?)', [ids]);
  const known = new Set(found.map(r => r.student_id));
  const missing = ids.filter(id => !known.has(id));
  if (missing.length) throw unprocessable('Unknown student id(s).', missing.map(id => ({ field: 'studentId', message: `${id} does not exist` })));

  const totals = await withTransaction(async conn => {
    let saved = 0, cleared = 0;
    for (const { studentId, parsed } of parsedEntries) {
      const r = await writePeriods(conn, { studentId, courseCode, term: sem.term, teacherId: req.user.teacherId }, parsed);
      saved += r.saved; cleared += r.cleared;
    }
    return { saved, cleared };
  });

  res.json({ courseCode, semester: sem.key, entries: parsedEntries.length, ...totals });
}));

/* ---- DELETE /students/:studentId/grades/:courseCode/:period -------------- */
router.delete('/students/:studentId/grades/:courseCode/:period', authenticate, requireRole('Teacher'), asyncHandler(async (req, res) => {
  const { studentId, courseCode, period } = req.params;
  if (!['midterm', 'final'].includes(period)) throw unprocessable('The period must be "midterm" or "final".');
  const sem = semesterFromKey(req.query.semester || '1st');
  await assertCourseAllowed(req, courseCode);

  const result = await withTransaction(conn =>
    writePeriods(conn, { studentId, courseCode, term: sem.term, teacherId: req.user.teacherId }, { [period]: { clear: true } }));
  if (!result.cleared) throw notFound('There is no saved grade for that student, course, semester and period.');
  res.status(204).end();
}));

module.exports = router;
