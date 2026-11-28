/* Students (staff only, except that a student may read their own record)
     GET    /api/v1/students            list, filter with ?section=&status=&q=
     GET    /api/v1/students/:id        one student + activity and semester summaries
     POST   /api/v1/students            create (Teacher / Administrator)
     PATCH  /api/v1/students/:id        update name, section or status (Teacher / Administrator)
     DELETE /api/v1/students/:id        remove (Administrator only) */
const express = require('express');
const config = require('../config');
const { query, withTransaction } = require('../db');
const { authenticate, requireRole, STAFF } = require('../middleware/auth');
const { asyncHandler, notFound, forbidden, badRequest, unprocessable } = require('../utils/errors');
const { str, oneOf, bodyObject } = require('../utils/validate');
const { num, semesterFromTerm } = require('../utils/grades');

const router = express.Router();
const STATUSES = ['Active', 'Pending', 'Inactive'];

const STUDENT_SQL = `
  SELECT s.student_id, s.full_name, s.status, s.section_id, sec.section_name, s.user_id, s.created_at
  FROM students s JOIN sections sec ON sec.section_id = s.section_id`;

const toStudent = r => ({
  id: r.student_id, name: r.full_name, section: r.section_name, sectionId: r.section_id,
  status: r.status, hasAccount: r.user_id !== null, createdAt: r.created_at
});

async function findStudent(id) {
  const [row] = await query(`${STUDENT_SQL} WHERE s.student_id = ?`, [id]);
  return row ? toStudent(row) : null;
}

/* Accept either "sectionId": 1 or "section": "BSIT 2A" */
async function resolveSectionId(body) {
  if (body.sectionId !== undefined) {
    const [row] = await query('SELECT section_id FROM sections WHERE section_id = ?', [Number(body.sectionId)]);
    if (!row) throw unprocessable('That section does not exist.', [{ field: 'sectionId', message: 'unknown section' }]);
    return row.section_id;
  }
  if (body.section !== undefined) {
    const [row] = await query('SELECT section_id FROM sections WHERE section_name = ?', [String(body.section).trim()]);
    if (!row) throw unprocessable('That section does not exist.', [{ field: 'section', message: 'unknown section' }]);
    return row.section_id;
  }
  return undefined;
}

/* ---- GET /students ------------------------------------------------------ */
router.get('/', authenticate, requireRole(...STAFF), asyncHandler(async (req, res) => {
  const where = [], params = [];
  if (req.query.section) { where.push('sec.section_name = ?'); params.push(req.query.section); }
  if (req.query.status)  { where.push('s.status = ?');         params.push(req.query.status); }
  if (req.query.q)       { where.push('(s.full_name LIKE ? OR s.student_id LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }

  const rows = await query(`${STUDENT_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.student_id`, params);
  res.json(rows.map(toStudent));
}));

/* ---- GET /students/:id -------------------------------------------------- */
router.get('/:id', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role === 'Student' && req.user.studentId !== req.params.id) {
    throw forbidden('Students can only view their own record.');
  }
  const student = await findStudent(req.params.id);
  if (!student) throw notFound(`Student ${req.params.id} was not found.`);

  const [activity] = await query('SELECT * FROM v_student_activity_summary WHERE student_id = ?', [req.params.id]);
  const summaries = await query('SELECT * FROM v_student_summary WHERE student_id = ? ORDER BY school_term', [req.params.id]);

  res.json({
    ...student,
    activitySummary: activity ? {
      total: num(activity.total_activities), submitted: num(activity.submitted),
      late: num(activity.late), missing: num(activity.missing), pending: num(activity.pending)
    } : null,
    semesterSummaries: summaries.map(s => ({
      semester: (semesterFromTerm(s.school_term) || {}).key || s.school_term,
      gwa: num(s.gwa), passed: num(s.passed_subjects), failed: num(s.failed_subjects),
      incomplete: num(s.incomplete_subjects), dropped: num(s.dropped_subjects),
      inProgress: num(s.in_progress_subjects), totalSubjects: num(s.total_subjects)
    }))
  });
}));

/* ---- POST /students ----------------------------------------------------- */
router.post('/', authenticate, requireRole(...STAFF), asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  const fullName = str(body, 'fullName', { min: 2, max: 100 });
  const status = oneOf(body, 'status', STATUSES, { optional: true }) || 'Pending';
  const sectionId = await resolveSectionId(body);
  if (sectionId === undefined) throw unprocessable('"section" (name) or "sectionId" is required.', [{ field: 'section', message: 'required' }]);

  const startYear = config.schoolYear.split('-')[0];
  const prefix = `ST-${startYear}-`;

  const id = await withTransaction(async conn => {
    const [[last]] = await conn.query(
      'SELECT MAX(CAST(SUBSTRING(student_id, ?) AS UNSIGNED)) AS n FROM students WHERE student_id LIKE ?',
      [prefix.length + 1, `${prefix}%`]);
    const newId = prefix + String((last.n || 0) + 1).padStart(3, '0');

    await conn.query('INSERT INTO students (student_id, full_name, section_id, status) VALUES (?, ?, ?, ?)',
      [newId, fullName, sectionId, status]);
    /* Same rule as the seed data: a new student is enrolled in every course for the 1st semester
       and gets a "Pending" row for every existing activity. */
    await conn.query('INSERT INTO enrollments (student_id, course_code, school_term) SELECT ?, course_code, ? FROM courses',
      [newId, config.semesters[0].term]);
    await conn.query('INSERT INTO submissions (assignment_id, student_id) SELECT assignment_id, ? FROM assignments', [newId]);
    return newId;
  });

  res.status(201).location(`/api/v1/students/${id}`).json(await findStudent(id));
}));

/* ---- PATCH /students/:id ------------------------------------------------ */
router.patch('/:id', authenticate, requireRole(...STAFF), asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  const sets = [], params = [];

  const fullName = str(body, 'fullName', { min: 2, max: 100, optional: true });
  if (fullName !== undefined) { sets.push('full_name = ?'); params.push(fullName); }

  const status = oneOf(body, 'status', STATUSES, { optional: true });
  if (status !== undefined) { sets.push('status = ?'); params.push(status); }

  const sectionId = await resolveSectionId(body);
  if (sectionId !== undefined) { sets.push('section_id = ?'); params.push(sectionId); }

  if (!sets.length) throw badRequest('Send at least one of: fullName, section, sectionId, status.');

  await query(`UPDATE students SET ${sets.join(', ')} WHERE student_id = ?`, [...params, req.params.id]);
  const updated = await findStudent(req.params.id);
  if (!updated) throw notFound(`Student ${req.params.id} was not found.`);
  res.json(updated);
}));

/* ---- DELETE /students/:id ----------------------------------------------- */
router.delete('/:id', authenticate, requireRole('Administrator'), asyncHandler(async (req, res) => {
  const result = await query('DELETE FROM students WHERE student_id = ?', [req.params.id]);   // enrollments, grades, submissions cascade
  if (!result.affectedRows) throw notFound(`Student ${req.params.id} was not found.`);
  res.status(204).end();
}));

module.exports = router;
