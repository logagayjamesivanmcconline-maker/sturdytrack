/* Academic reports (Teacher / Administrator)
     GET /api/v1/reports/overview?semester=1st   EVERYTHING the Academic Reports page needs in one call:
                                                 school summary, per-course figures, per-section figures
                                                 (Section A / Section B kept separate) and the grade distribution
     GET /api/v1/reports/summary?semester=1st    headline numbers (taken from the overview)
     GET /api/v1/reports/courses?semester=1st    class average, best/lowest grade, pass/fail per course
     GET /api/v1/reports/sections?semester=1st   average semester grade per section per course

   The numbers are computed from the view v_semester_report – the same view the grade pages already use,
   so if grades load, reports load. */
const express = require('express');
const { query } = require('../db');
const { authenticate, requireRole, STAFF } = require('../middleware/auth');
const { asyncHandler } = require('../utils/errors');
const { semesterFromKey } = require('../utils/grades');

const router = express.Router();
router.use(authenticate, requireRole(...STAFF));

const round2 = x => Math.round(x * 100) / 100;
const numOrNull = v => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

/* Average of the numbers in a list (null when there are none) */
function avg(list) {
  const nums = list.map(numOrNull).filter(v => v !== null);
  return nums.length ? round2(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
}

/* Count the remarks of a list of semester rows */
function tally(rows) {
  const t = { total: rows.length, passed: 0, failed: 0, incomplete: 0, dropped: 0, inProgress: 0, notGraded: 0 };
  rows.forEach(r => {
    switch (r.remarks) {
      case 'Passed':      t.passed++; break;
      case 'Failed':      t.failed++; break;
      case 'Incomplete':  t.incomplete++; break;
      case 'Dropped':     t.dropped++; break;
      case 'In progress': t.inProgress++; break;
      default:            t.notGraded++;
    }
  });
  return t;
}

const passRateOf = t => (t.passed + t.failed ? Math.round((t.passed / (t.passed + t.failed)) * 100) : 0);

function studentCounts(list) {
  return {
    total: list.length,
    active: list.filter(s => s.status === 'Active').length,
    pending: list.filter(s => s.status === 'Pending').length,
    inactive: list.filter(s => s.status === 'Inactive').length
  };
}

/* Grade bands for the distribution chart (college scale: lower is better) */
const BANDS = ['1.00 – 1.25', '1.50 – 1.75', '2.00 – 2.25', '2.50 – 3.00', '5.00 (Failed)'];
function bandOf(g) {
  if (g <= 1.25) return 0;
  if (g <= 1.75) return 1;
  if (g <= 2.25) return 2;
  if (g <= 3.00) return 3;
  return 4;
}

async function buildOverview(semesterKey) {
  const sem = semesterFromKey(semesterKey || '1st');

  const [sectionRows, studentRows, courseRows, gradeRows] = await Promise.all([
    query('SELECT section_name FROM sections ORDER BY section_name'),
    query(`SELECT s.student_id, s.full_name, s.status, sec.section_name
           FROM students s JOIN sections sec ON sec.section_id = s.section_id
           ORDER BY s.student_id`),
    query(`SELECT c.course_code, c.course_name, t.full_name AS teacher_name
           FROM courses c JOIN teachers t ON t.teacher_id = c.teacher_id
           ORDER BY c.teacher_id, c.course_code`),
    query(`SELECT student_id, section_name, course_code, midterm_grade, final_grade, semester_grade, remarks
           FROM v_semester_report WHERE school_term = ?`, [sem.term])
  ]);

  const sectionNames = sectionRows.map(r => r.section_name);
  const rows = gradeRows.map(r => ({
    studentId: r.student_id, section: r.section_name, courseCode: r.course_code,
    midterm: numOrNull(r.midterm_grade), final: numOrNull(r.final_grade),
    grade: numOrNull(r.semester_grade), remarks: r.remarks
  }));
  const students = studentRows.map(r => ({ id: r.student_id, name: r.full_name, status: r.status, section: r.section_name }));

  /* ---- per course ---- */
  const courseFigures = list => {
    const grades = list.map(r => r.grade).filter(g => g !== null);
    const t = tally(list);
    return {
      classAverage: avg(grades),
      bestGrade: grades.length ? Math.min(...grades) : null,
      lowestGrade: grades.length ? Math.max(...grades) : null,
      midtermAverage: avg(list.map(r => r.midterm)),
      finalAverage: avg(list.map(r => r.final)),
      passed: t.passed, failed: t.failed, incomplete: t.incomplete, dropped: t.dropped, inProgress: t.inProgress
    };
  };
  const courses = courseRows.map(c => ({
    courseCode: c.course_code, courseName: c.course_name, teacherName: c.teacher_name,
    ...courseFigures(rows.filter(r => r.courseCode === c.course_code))
  }));

  /* ---- per section: Section A and Section B are reported separately ---- */
  const bySection = sectionNames.map(name => {
    const secRows = rows.filter(r => r.section === name);
    const secStudents = students.filter(s => s.section === name);
    const t = tally(secRows);
    return {
      section: name,
      students: studentCounts(secStudents),
      entries: t,
      passRate: passRateOf(t),
      average: avg(secRows.map(r => r.grade)),
      courses: courseRows.map(c => {
        const f = courseFigures(secRows.filter(r => r.courseCode === c.course_code));
        return { courseCode: c.course_code, average: f.classAverage, midtermAverage: f.midtermAverage,
                 finalAverage: f.finalAverage, passed: f.passed, failed: f.failed };
      }),
      studentList: secStudents.map(s => {
        const mine = secRows.filter(r => r.studentId === s.id);
        const st = tally(mine);
        return { id: s.id, name: s.name, status: s.status, gwa: avg(mine.map(r => r.grade)),
                 passed: st.passed, failed: st.failed, other: st.total - st.passed - st.failed };
      })
    };
  });

  const all = tally(rows);

  /* ---- grade distribution (all sections + each section) ---- */
  const countBands = list => {
    const out = BANDS.map(() => 0);
    list.forEach(r => { if (r.grade !== null) out[bandOf(r.grade)]++; });
    return out;
  };
  const distribution = {
    labels: BANDS,
    total: countBands(rows),
    bySection: Object.fromEntries(sectionNames.map(n => [n, countBands(rows.filter(r => r.section === n))]))
  };

  return {
    semester: sem.key,
    source: 'server',
    sections: sectionNames,
    summary: {
      students: studentCounts(students),
      courses: courseRows.length,
      entries: all,
      passRate: passRateOf(all),
      average: avg(rows.map(r => r.grade))
    },
    courses,
    bySection,
    distribution
  };
}

router.get('/overview', asyncHandler(async (req, res) => {
  res.json(await buildOverview(req.query.semester));
}));

/* ---- the three original endpoints, now derived from the overview (same response shapes as before) ---- */
router.get('/summary', asyncHandler(async (req, res) => {
  const o = await buildOverview(req.query.semester);
  const e = o.summary.entries;
  res.json({
    semester: o.semester, students: o.summary.students, courses: o.summary.courses,
    entries: { total: e.total, passed: e.passed, failed: e.failed, incomplete: e.incomplete, dropped: e.dropped, inProgress: e.inProgress, notGraded: e.notGraded },
    passRate: o.summary.passRate
  });
}));

router.get('/courses', asyncHandler(async (req, res) => {
  const o = await buildOverview(req.query.semester);
  res.json(o.courses.map(c => ({
    courseCode: c.courseCode, courseName: c.courseName, teacherName: c.teacherName, semester: o.semester,
    classAverage: c.classAverage, bestGrade: c.bestGrade, lowestGrade: c.lowestGrade,
    passed: c.passed, failed: c.failed, incomplete: c.incomplete, dropped: c.dropped, inProgress: c.inProgress
  })));
}));

router.get('/sections', asyncHandler(async (req, res) => {
  const o = await buildOverview(req.query.semester);
  res.json(o.bySection.flatMap(s => s.courses.map(c => ({ section: s.section, courseCode: c.courseCode, average: c.average, semester: o.semester }))));
}));

module.exports = router;
module.exports.buildOverview = buildOverview;
