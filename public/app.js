/* ==========================================================================
   TABLE OF CONTENTS (JavaScript)
   1. Constants
   2. Live data (loaded from the REST API through api.js)
   3. App state
   4. Utility functions
   5. Reusable UI components
   6. Page templates
   7. Manage Grades (editable grade sheet)
   7b. Data visualization (uses StudyTrackCharts component from charts.js)
   8. Router
   9. Role-based access
   10. Event listeners (navigation, login, logout)
   ========================================================================== */


/* 1. CONSTANTS
   -------------------------------------------------------------------------- */
/* College grading system (1.00 = highest, 3.00 = lowest passing, 5.00 = failed) */
let PASSING_GRADE = 3.0;                       // confirmed by GET /meta after login

/* Semesters and how the semester grade is calculated */
let SCHOOL_YEAR = 'A.Y. 2026–2027';             // replaced by GET /meta after login
const SEMESTERS = [
  { key: '1st', label: '1st Semester' },
  { key: '2nd', label: '2nd Semester' }
];
const MIDTERM_WEIGHT = 0.5;        // semester grade = 50% midterm + 50% final
const FINAL_WEIGHT   = 0.5;
const SEMESTER_ROUND_STEP = 0.01;  // semester grade is rounded to 2 decimals (use 0.25 for quarter steps)
let STUDENT_ACCOUNT_ID = null;                 // set after login: a student's own id (staff: first student, for the dashboard preview)

/* Percentage → college grade table (highest first) */
const GRADE_SCALE = [
  { min: 97, grade: 1.00, range: '97–100%' },
  { min: 94, grade: 1.25, range: '94–96%'  },
  { min: 91, grade: 1.50, range: '91–93%'  },
  { min: 88, grade: 1.75, range: '88–90%'  },
  { min: 85, grade: 2.00, range: '85–87%'  },
  { min: 82, grade: 2.25, range: '82–84%'  },
  { min: 79, grade: 2.50, range: '79–81%'  },
  { min: 76, grade: 2.75, range: '76–78%'  },
  { min: 75, grade: 3.00, range: '75%'      },
  { min: 0,  grade: 5.00, range: 'Below 75%' }
];
const VALID_GRADES = GRADE_SCALE.map(s => s.grade);   // 1, 1.25 … 3, 5
const STAFF_ROLES = ['Teacher', 'Administrator'];

const PAGE_LABELS = {
  dashboard:     'Dashboard',
  grades:        'My Grades',
  schedule:      'Class Schedule',
  assignments:   'Assignments',
  announcements: 'Announcements',
  notifications: 'Notifications',
  students:      'Students',
  managegrades:  'Manage Grades',
  reports:       'Academic Reports'
};

const AVATAR_INITIALS = { Student: 'ST', Teacher: 'TC', Administrator: 'AD' };


/* 2. LIVE DATA  (loaded from the REST API – see api.js)
   --------------------------------------------------------------------------
   The arrays below keep the same shapes the page templates always used, but they are
   no longer typed in by hand: every one of them is filled by a GET request.            */
let grades = [];            // subjects { course, code, teacher }        ← GET /courses
let tasks = [];             // assignments                              ← GET /assignments
let submissionFiles = {};   // uploaded file names by assignment/student
let submissionMeta = {};    // { fileName, submittedAt } by assignment/student
let schedule = [];          // one entry per course                     ← GET /schedule
let announcements = [];     //                                          ← GET /announcements
let students = [];          // [id, name, section, status]              ← GET /students  (or /auth/me for a student)
let notifications = [];     // the logged-in user's notifications       ← GET /notifications
let reportData = { overview: null, error: null };                    // ← GET /reports/overview (or built in the browser if the server cannot answer)
let currentUser = null;     // { id, username, role, fullName, studentId, ... } ← POST /auth/login
let appToday = null;        // 'YYYY-MM-DD' from GET /meta (the school's "today")

/* Statuses a teacher can give an activity */
const SUBMISSION_STATUSES = ['Submitted', 'Late', 'Missing', 'Pending'];

/* --- Text safety: names and titles are typed by users, so they are escaped before they go into HTML --- */
function escapeHtml(text) {
  return String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function unescapeHtml(text) {
  return String(text ?? '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<').replace(/&amp;/g, '&');
}

/* --- Date helpers (plain string maths, so the browser's time zone can never shift a date) --- */
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG  = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function parseIso(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(text || '');
  return m ? { y: +m[1], mo: +m[2], d: +m[3], h: m[4] === undefined ? null : +m[4], mi: m[5] === undefined ? null : +m[5] } : null;
}
function formatDate(iso)      { const p = parseIso(iso); return p ? `${MONTHS_SHORT[p.mo - 1]} ${p.d}, ${p.y}` : ''; }       // Oct 14, 2026
function formatShortDate(iso) { const p = parseIso(iso); return p ? `${MONTHS_SHORT[p.mo - 1]} ${p.d}` : '—'; }               // Oct 14
function formatLongDate(iso) {                                                                                               // Saturday, October 10, 2026
  const p = parseIso(iso);
  if (!p) return '';
  const weekday = new Date(Date.UTC(p.y, p.mo - 1, p.d)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  return `${weekday}, ${MONTHS_LONG[p.mo - 1]} ${p.d}, ${p.y}`;
}
function formatClock(hhmm) {                                                                                                  // 13:00 → 1:00 PM
  const [h, m] = String(hhmm).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
function formatDateTime(text) {                                                                                               // Oct 9, 2026 · 3:15 PM
  const p = parseIso(text);
  if (!p) return '';
  return p.h === null ? formatDate(text) : `${formatDate(text)} · ${formatClock(`${p.h}:${p.mi}`)}`;
}
function todayIso() { return appToday || new Date().toISOString().slice(0, 10); }
function addDaysIso(iso, n) {
  const p = parseIso(iso);
  const d = new Date(Date.UTC(p.y, p.mo - 1, p.d + n));
  return d.toISOString().slice(0, 10);
}

/* --- Loaders: one function per resource (each is a GET through StudyTrackAPI) --- */
async function loadMeta() {
  const meta = await StudyTrackAPI.meta();
  appToday = meta.today;
  PASSING_GRADE = meta.passingGrade;
  SCHOOL_YEAR = `A.Y. ${String(meta.schoolYear).replace('-', '–')}`;
}

async function loadCourses() {
  grades = (await StudyTrackAPI.courses()).map(c => ({ course: c.name, code: c.code, teacher: c.teacherName }));
}

/* The API returns one row per meeting day; the page shows one line per course ("Monday · Wednesday") */
async function loadSchedule() {
  const rows = await StudyTrackAPI.schedule();
  const byCourse = new Map();
  rows.forEach(r => {
    if (!byCourse.has(r.courseCode)) byCourse.set(r.courseCode, { start: r.startTime, name: r.courseName, room: r.room, days: [] });
    byCourse.get(r.courseCode).days.push(r.day);
  });
  schedule = [...byCourse.values()]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map(c => ({ time: formatClock(c.start), name: c.name, room: c.room, days: c.days.join(' · ') }));
}

async function loadAnnouncements() {
  announcements = (await StudyTrackAPI.announcements()).map(a => ({
    id: a.id, title: escapeHtml(a.title), body: escapeHtml(a.body), by: escapeHtml(a.by),
    date: formatDate(a.postedAt), postedAt: a.postedAt
  }));
}

/* Assignments + the submission status of every (student, assignment) pair the user may see */
async function loadAssignments() {
  const [list, subs] = await Promise.all([StudyTrackAPI.assignments(), StudyTrackAPI.submissions()]);
  tasks = list.map(a => ({
    id: a.id, name: escapeHtml(a.title), description: a.description ? escapeHtml(a.description) : '', course: a.courseName, courseCode: a.courseCode,
    due: formatDate(a.dueDate), dueDate: a.dueDate, status: a.status, postedBy: a.postedBy || ''
  }));
  const indexOf = new Map(tasks.map((t, i) => [t.id, i]));
  editableSubmissions = {};
  submissionFiles = {};
  submissionMeta = {};
  subs.forEach(sub => {
    if (sub.fileName) {
      submissionFiles[`${sub.assignmentId}:${sub.studentId}`] = sub.fileName;
      submissionMeta[`${sub.assignmentId}:${sub.studentId}`] = { fileName: sub.fileName, submittedAt: sub.submittedAt };
    }
    const i = indexOf.get(sub.assignmentId);
    if (i === undefined) return;
    if (!editableSubmissions[sub.studentId]) editableSubmissions[sub.studentId] = tasks.map(() => 'Pending');
    editableSubmissions[sub.studentId][i] = sub.status;
  });
}

/* Staff load the whole roster; a student only knows themselves (from the login profile) */
async function loadStudents() {
  if (isStaff()) {
    students = (await StudyTrackAPI.students()).map(s => [s.id, escapeHtml(s.name), s.section, s.status]);
  } else {
    students = currentUser && currentUser.studentId
      ? [[currentUser.studentId, escapeHtml(currentUser.fullName), currentUser.section || '', 'Active']] : [];
  }
}

/* Turn the flat list from GET /grades into the structure the grade pages use:
   record.grades[semester][courseName] = { midterm, final }   (a missing key means "not graded") */
function buildGradeRecords(rows) {
  const records = new Map(students.map(([id, name, section]) => [id, { id, name, section, grades: { '1st': {}, '2nd': {} } }]));
  rows.forEach(r => {
    const rec = records.get(r.studentId);
    if (!rec) return;
    const entry = {};
    if (r.midterm !== null) entry.midterm = r.midterm;       // a number, 'INC' or 'DRP'
    if (r.final !== null)   entry.final = r.final;
    if (!Object.keys(entry).length) return;
    if (!rec.grades[r.semester]) rec.grades[r.semester] = {};
    rec.grades[r.semester][r.courseName] = entry;
  });
  return [...records.values()];
}

async function loadGrades() {
  editableBulkGrades = buildGradeRecords(await StudyTrackAPI.grades({ semester: 'all' }));
}

async function loadNotifications() {
  notifications = (await StudyTrackAPI.notifications()).map(n => ({
    id: n.id, type: n.type, title: escapeHtml(n.title), message: escapeHtml(n.message), isRead: n.isRead, createdAt: n.createdAt
  }));
  updateNotificationBadge();
}

/* Names of the sections that exist (Section A / Section B …), taken from the roster */
function sectionNamesInUse() {
  return [...new Set(students.map(s => s[2]).filter(Boolean))].sort();
}

/* "BSIT 2A" → "Section A" */
function sectionLetter(name) {
  const m = /([A-Z])\s*$/.exec(String(name || ''));
  return m ? `Section ${m[1]}` : String(name || 'Section');
}

/* The same report the server builds, calculated here from the grades already loaded.
   It is only used when GET /reports/overview cannot be reached, so the page never stays empty. */
function buildLocalOverview() {
  const round2 = x => Math.round(x * 100) / 100;
  const avg = list => { const n = list.filter(isNumericGrade); return n.length ? round2(n.reduce((a, b) => a + b, 0) / n.length) : null; };
  const remarkOf = calc => calc.state === 'none' ? 'Not graded' : calc.state === 'awaiting' ? 'In progress' : gradeStatus(calc.value);

  const rows = [];
  editableBulkGrades.forEach(rec => grades.forEach(g => {
    const e = termEntry(rec, g.course);
    const calc = computeSemesterGrade(e.midterm, e.final);
    rows.push({
      studentId: rec.id, section: rec.section, courseCode: g.code,
      midterm: isNumericGrade(e.midterm) ? e.midterm : null, final: isNumericGrade(e.final) ? e.final : null,
      grade: isNumericGrade(calc.value) ? calc.value : null, remarks: remarkOf(calc)
    });
  }));

  const tally = list => {
    const t = { total: list.length, passed: 0, failed: 0, incomplete: 0, dropped: 0, inProgress: 0, notGraded: 0 };
    list.forEach(r => {
      if (r.remarks === 'Passed') t.passed++; else if (r.remarks === 'Failed') t.failed++;
      else if (r.remarks === 'Incomplete') t.incomplete++; else if (r.remarks === 'Dropped') t.dropped++;
      else if (r.remarks === 'In progress') t.inProgress++; else t.notGraded++;
    });
    return t;
  };
  const rate = t => (t.passed + t.failed ? Math.round((t.passed / (t.passed + t.failed)) * 100) : 0);
  const counts = list => ({
    total: list.length,
    active: list.filter(s => s[3] === 'Active').length,
    pending: list.filter(s => s[3] === 'Pending').length,
    inactive: list.filter(s => s[3] === 'Inactive').length
  });
  const figures = list => {
    const gs = list.map(r => r.grade).filter(g => g !== null);
    const t = tally(list);
    return {
      classAverage: avg(gs), bestGrade: gs.length ? Math.min(...gs) : null, lowestGrade: gs.length ? Math.max(...gs) : null,
      midtermAverage: avg(list.map(r => r.midterm)), finalAverage: avg(list.map(r => r.final)),
      passed: t.passed, failed: t.failed, incomplete: t.incomplete, dropped: t.dropped, inProgress: t.inProgress
    };
  };

  const sectionNames = sectionNamesInUse();
  const BANDS = ['1.00 – 1.25', '1.50 – 1.75', '2.00 – 2.25', '2.50 – 3.00', '5.00 (Failed)'];
  const band = g => (g <= 1.25 ? 0 : g <= 1.75 ? 1 : g <= 2.25 ? 2 : g <= 3 ? 3 : 4);
  const bands = list => { const o = BANDS.map(() => 0); list.forEach(r => { if (r.grade !== null) o[band(r.grade)]++; }); return o; };
  const all = tally(rows);

  return {
    semester: activeSemester,
    source: 'browser',
    sections: sectionNames,
    summary: { students: counts(students), courses: grades.length, entries: all, passRate: rate(all), average: avg(rows.map(r => r.grade)) },
    courses: grades.map(g => ({
      courseCode: g.code, courseName: g.course, teacherName: g.teacher, ...figures(rows.filter(r => r.courseCode === g.code))
    })),
    bySection: sectionNames.map(name => {
      const secRows = rows.filter(r => r.section === name);
      const secStudents = students.filter(s => s[2] === name);
      const t = tally(secRows);
      return {
        section: name, students: counts(secStudents), entries: t, passRate: rate(t), average: avg(secRows.map(r => r.grade)),
        courses: grades.map(g => {
          const f = figures(secRows.filter(r => r.courseCode === g.code));
          return { courseCode: g.code, average: f.classAverage, midtermAverage: f.midtermAverage, finalAverage: f.finalAverage, passed: f.passed, failed: f.failed };
        }),
        studentList: secStudents.map(s => {
          const mine = secRows.filter(r => r.studentId === s[0]);
          const st = tally(mine);
          return { id: s[0], name: unescapeHtml(s[1]), status: s[3], gwa: avg(mine.map(r => r.grade)), passed: st.passed, failed: st.failed, other: st.total - st.passed - st.failed };
        })
      };
    }),
    distribution: { labels: BANDS, total: bands(rows), bySection: Object.fromEntries(sectionNames.map(n => [n, bands(rows.filter(r => r.section === n))])) }
  };
}

/* Ask the server for the report; if that fails, build it here and remember why (the page shows the reason) */
async function loadReports() {
  try {
    reportData = { overview: await StudyTrackAPI.reportOverview(activeSemester), error: null };
  } catch (err) {
    reportData = { overview: buildLocalOverview(), error: err.message || 'The report request failed.' };
  }
}

/* Everything the app needs right after login */
async function loadAllData() {
  await loadMeta();
  await Promise.all([loadCourses(), loadSchedule(), loadAnnouncements(), loadAssignments(), loadStudents(), loadNotifications()]);
  await loadGrades();                                        // needs the roster and the subjects first
  STUDENT_ACCOUNT_ID = currentRole === 'Student' ? (currentUser.studentId || null) : (students[0] ? students[0][0] : null);
}

function updateNotificationBadge() {
  const badge = document.getElementById('navBadge');
  if (!badge) return;
  const unread = notifications.filter(n => !n.isRead).length;
  badge.textContent = unread;
  badge.style.display = unread ? '' : 'none';
}


/* 3. APP STATE
   -------------------------------------------------------------------------- */
const content = document.getElementById('content');

let currentPage = 'dashboard';
let activeSemester = SEMESTERS[0].key;        // '1st' | '2nd' — shared by every grade page
let currentRole = 'Student';                  // 'Student' | 'Teacher' | 'Administrator'
let editableBulkGrades = [];                  // every student's midterm/final grades (loaded from GET /grades)
let editableSubmissions = {};                 // who submitted what: { studentId: [status per task] } (GET /submissions)


/* 4. UTILITY FUNCTIONS
   -------------------------------------------------------------------------- */
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2600);
}

/* --- College grade helpers --- */

/* 88 → 1.75, 64 → 5.00 */
function percentToGrade(percent) {
  const row = GRADE_SCALE.find(s => Number(percent) >= s.min);
  return row ? row.grade : 5.00;
}

/* A grade is a number (1.00–5.00) or the text 'INC' / 'DRP'. */
function isNumericGrade(g) {
  return typeof g === 'number' && !Number.isNaN(g);
}

/* Lower is better: 1.00–3.00 passes */
function isPassing(g) {
  return isNumericGrade(g) && g <= PASSING_GRADE;
}

function formatGrade(g) {
  if (isNumericGrade(g)) return g.toFixed(2);
  if (g === 'INC' || g === 'DRP') return g;
  return '';
}

function gradeStatus(g) {
  if (g === 'INC') return 'Incomplete';
  if (g === 'DRP') return 'Dropped';
  if (!isNumericGrade(g)) return 'Not graded';
  return isPassing(g) ? 'Passed' : 'Failed';
}

function gradeRange(g) {
  const row = GRADE_SCALE.find(s => s.grade === g);
  return row ? row.range : '';
}

/* Average of the numeric grades in a list (INC / DRP / blank are skipped) */
function averageGrade(list) {
  const nums = list.filter(isNumericGrade);
  if (!nums.length) return null;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
}

/* --- Semester helpers --- */

function semesterLabel(key = activeSemester) {
  return (SEMESTERS.find(s => s.key === key) || SEMESTERS[0]).label;
}

/* Round to the nearest step (0.01 by default, so 1.185 becomes 1.19) */
function roundToStep(x, step = SEMESTER_ROUND_STEP) {
  return Number((Math.round(x / step + 1e-9) * step).toFixed(2));
}

/* The automatic calculator.
   Semester grade = (Midterm × 50%) + (Final × 50%), rounded to 2 decimals.
   A result above 3.00 is recorded as 5.00. INC / DRP in either term carries over. */
function computeSemesterGrade(midterm, final) {
  const has = v => v !== undefined && v !== null && v !== '';
  const m = has(midterm), f = has(final);

  if (!m && !f)                              return { value: undefined, state: 'none',     note: '' };
  if (midterm === 'DRP' || final === 'DRP')  return { value: 'DRP',     state: 'drp',      note: 'Dropped' };
  if (midterm === 'INC' || final === 'INC')  return { value: 'INC',     state: 'inc',      note: 'Incomplete' };
  if (!m || !f)                              return { value: undefined, state: 'awaiting', note: m ? 'Awaiting final' : 'Awaiting midterm' };

  const raw   = midterm * MIDTERM_WEIGHT + final * FINAL_WEIGHT;
  const value = raw > PASSING_GRADE ? 5.00 : Math.max(1, roundToStep(raw));
  return { value, raw, state: 'complete', note: '' };
}

/* One student's midterm / final entry for a subject in a semester */
function termEntry(record, course, sem = activeSemester) {
  return ((record && record.grades && record.grades[sem]) || {})[course] || {};
}

/* The calculated semester grade of a student in a subject */
function gradeOf(record, course, sem = activeSemester) {
  const e = termEntry(record, course, sem);
  return computeSemesterGrade(e.midterm, e.final).value;
}

/* Status wording that also knows about "in progress" (one term entered) */
function semesterStatus(record, course, sem = activeSemester) {
  const e = termEntry(record, course, sem);
  const calc = computeSemesterGrade(e.midterm, e.final);
  return calc.state === 'awaiting' ? 'In progress' : gradeStatus(calc.value);
}

function semesterTag(calc) {
  if (calc.state === 'awaiting') return '<span class="tag warn">In progress</span>';
  return gradeTag(calc.value);
}

/* The logged-in student's subjects with their midterm, final and semester grade */
function myGradeRows(sem = activeSemester) {
  const rec = editableBulkGrades.find(r => r.id === STUDENT_ACCOUNT_ID);
  return grades.map(g => {
    const e = termEntry(rec, g.course, sem);
    const calc = computeSemesterGrade(e.midterm, e.final);
    return { ...g, midterm: e.midterm, final: e.final, grade: calc.value, state: calc.state, note: calc.note };
  });
}

/* Semester switch shown on every grade page */
function semesterTabs() {
  const tabs = SEMESTERS.map(s => `
    <button type="button" role="tab" class="sem-btn${s.key === activeSemester ? ' active' : ''}"
            data-sem="${s.key}" aria-selected="${s.key === activeSemester}">${s.label}</button>`).join('');
  return `<div class="sem-tabs" role="tablist" aria-label="Semester">${tabs}<span class="sem-year">${SCHOOL_YEAR}</span></div>`;
}

/* Summary numbers for the logged-in student's own grades (current semester) */
function studentStats() {
  const list = myGradeRows().map(g => g.grade);
  const passed = list.filter(isPassing).length;
  return { gwa: averageGrade(list), passed, total: list.length, failed: list.filter(g => gradeStatus(g) === 'Failed').length };
}

/* Pass / fail counts over the whole teacher grade sheet */
function classStats() {
  let pass = 0, fail = 0, other = 0;
  editableBulkGrades.forEach(r => grades.forEach(g => {
    const s = gradeStatus(gradeOf(r, g.course));
    if (s === 'Passed') pass++; else if (s === 'Failed') fail++; else other++;
  }));
  const graded = pass + fail;
  return { pass, fail, other, rate: graded ? Math.round((pass / graded) * 100) : 0 };
}

function isStaff() {
  return STAFF_ROLES.includes(currentRole);
}

function deepCopy(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/* Hide table rows that don't match the text typed in a search box */
function bindTableSearch(inputId, bodyId) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.addEventListener('input', () => {
    const query = input.value.toLowerCase();
    document.querySelectorAll(`#${bodyId} tr`).forEach(row => {
      row.style.display = row.textContent.toLowerCase().includes(query) ? '' : 'none';
    });
  });
}


/* 5. REUSABLE UI COMPONENTS (return HTML strings)
   -------------------------------------------------------------------------- */
function gradeTag(g) {
  const s = gradeStatus(g);
  const cls = s === 'Passed' ? 'good' : s === 'Failed' ? 'bad' : 'warn';
  return `<span class="tag ${cls}">${s}</span>`;
}

function statCard(label, value, footer, icon) {
  return `
    <div class="card">
      <div class="stat-top">${label}<span class="stat-icon">${icon}</span></div>
      <div class="stat-num">${value}</div>
      <div class="stat-foot">${footer}</div>
    </div>`;
}

function pageHeader(title, description) {
  return `
    <h1 class="page-title">${title}</h1>
    <p class="page-desc">${description}</p>`;
}

/* Bar length: 1.00 = full, 5.00 = nearly empty (lower grade is better) */
function progressBar(g) {
  const color = isPassing(g) ? '#7650d8' : '#d95c67';
  const width = isNumericGrade(g) ? Math.max(6, Math.round(((5 - g) / 4) * 100)) : 0;
  return `<div class="bar"><span style="width:${width}%;background:${color}"></span></div>`;
}

function gradeRows() {
  const show = v => formatGrade(v) || '—';
  return myGradeRows().map(g => `
    <div class="grade-row">
      <div>
        <div class="course">${g.course}</div>
        <div class="teacher">${g.code} · Midterm ${show(g.midterm)} · Final ${show(g.final)}</div>
      </div>
      <div>
        <div class="progress-label"><span>${g.state === 'awaiting' ? g.note : gradeStatus(g.grade)}</span><b>${gradeRange(g.grade)}</b></div>
        ${progressBar(g.grade)}
      </div>
      <div class="grade">${show(g.grade)}</div>
    </div>`).join('');
}

function scheduleItems(list) {
  return list.map(s => `
    <div class="schedule-item">
      <div class="time">${s.time}</div>
      <div class="classbox"><strong>${s.name}</strong><small>${s.room} · ${s.days}</small></div>
    </div>`).join('');
}

function announcementItems(list) {
  return list.map(a => `
    <div class="announcement">
      <strong>${a.title}</strong>
      <p>${a.body}</p>
      <div class="sub">${a.by} · ${a.date}</div>
    </div>`).join('');
}

function taskItems(list) {
  return list.map(t => `
    <div class="task task-clickable" role="button" tabindex="0" onclick="openAssignmentDetail(${t.id})"
         onkeydown="if (event.key === 'Enter') openAssignmentDetail(${t.id})">
      <span class="task-dot"></span>
      <div><strong>${t.name}</strong><small>${t.course}</small><small>Due ${t.due}</small></div>
    </div>`).join('');
}

function notice(icon, title, text, time) {
  return `
    <div class="notice">
      <div class="notice-icon">${icon}</div>
      <div><strong>${title}</strong><p>${text}</p>${time}</div>
    </div>`;
}


/* 6. PAGE TEMPLATES
   -------------------------------------------------------------------------- */

/* --- Dashboard --- */
function dashboardPage() {
  const staff = isStaff();

  const greeting = staff ? `Good afternoon, ${currentRole}` : 'Good afternoon, Student';
  const subtitle = staff
    ? 'Here is your academic overview for today.'
    : 'Here is your academic progress at a glance. Keep up the great work!';

  const mine = studentStats();
  const openTasks = tasks.filter(t => !isClosedTask(t));
  const newThisWeek = announcements.filter(a => a.postedAt.slice(0, 10) >= addDaysIso(todayIso(), -7)).length;
  const gradedEntries = editableBulkGrades.reduce((n, r) => n + grades.filter(g => Object.keys(termEntry(r, g.course)).length).length, 0);

  const stats = [
    statCard(
      staff ? 'Students' : 'General average (GWA)',
      staff ? students.length : (formatGrade(mine.gwa) || '—'),
      `<span class="positive">${staff ? `${students.filter(s => s[3] === 'Active').length} active learners` : `Across ${grades.length} subjects`}</span>`,
      '▤'),
    statCard(
      staff ? 'Grades recorded' : 'Passing subjects',
      staff ? gradedEntries : `${mine.passed} of ${mine.total}`,
      semesterLabel(),
      '✓'),
    statCard(
      staff ? 'Pending reviews' : 'Upcoming tasks',
      staff ? students.filter(s => s[3] === 'Pending').length : openTasks.length,
      staff ? 'Accounts awaiting approval' : (openTasks.length ? `Next due: ${formatShortDate(openTasks[0].dueDate)}` : 'Nothing due'),
      '◷'),
    statCard('Announcements', announcements.length, `${newThisWeek} posted this week`, '◉')
  ].join('');

  return `
    <div class="welcome">
      <div><h1>${greeting} 👋</h1><p>${subtitle}</p></div>
      <div class="date-pill">▦ &nbsp; ${formatLongDate(todayIso())}</div>
    </div>

    <div class="stats">${stats}</div>

    <div class="layout">
      <!-- Left column -->
      <div>
        <div class="panel">
          <div class="panel-head">
            <div>
              <h2>${staff ? 'Recent student grades' : 'Academic performance'}</h2>
              <div class="sub">${staff ? 'Latest recorded grades across your classes' : `Your subject results · ${semesterLabel()}`}</div>
            </div>
            <button class="link" data-go="${staff ? 'managegrades' : 'grades'}">View all →</button>
          </div>
          ${gradeRows()}
        </div>

        <div class="panel">
          <div class="panel-head">
            <div><h2>Class schedule</h2><div class="sub">Your upcoming classes</div></div>
            <button class="link" data-go="schedule">Full schedule →</button>
          </div>
          ${scheduleItems(schedule.slice(0, 3))}
        </div>
      </div>

      <!-- Right column -->
      <div>
        <div class="panel">
          <div class="panel-head">
            <div><h2>Upcoming assignments</h2><div class="sub">Don't miss a deadline</div></div>
            <button class="link" data-go="assignments">See all →</button>
          </div>
          ${taskItems(tasks.slice(0, 3))}
        </div>

        <div class="panel">
          <div class="panel-head">
            <div><h2>Latest announcements</h2><div class="sub">Updates from your school</div></div>
            <button class="link" data-go="announcements">View all →</button>
          </div>
          ${announcementItems(announcements.slice(0, 2))}
        </div>
      </div>
    </div>`;
}

/* --- My Grades --- */
/* Date of the newest notification (a grade alert if there is one) */
function latestUpdateText() {
  const n = notifications.find(x => x.type === 'Grade') || notifications[0];
  return n ? formatShortDate(n.createdAt) : '—';
}

function gradesPage() {
  const stats = [
    statCard('General average (GWA)', formatGrade(studentStats().gwa) || '—', 'Lower is better · 1.00 is highest', '▤'),
    statCard('Passing subjects', `${studentStats().passed} / ${studentStats().total}`, `Passing grade: ${PASSING_GRADE.toFixed(2)} or better`, '✓'),
    statCard('Needs attention', `${studentStats().failed} subject${studentStats().failed === 1 ? '' : 's'}`, 'Consider contacting your teacher', '!'),
    statCard('Latest update', latestUpdateText(), 'Grade notifications enabled', '◷')
  ].join('');

  return `
    ${pageHeader('My Grades', 'Review your midterm, final and semester grades.')}
    ${semesterTabs()}
    <div class="stats">${stats}</div>
    <div class="panel">
      <div class="panel-head">
        <div><h2>Subject results · ${semesterLabel()}</h2><div class="sub">Semester grade = ${MIDTERM_WEIGHT * 100}% midterm + ${FINAL_WEIGHT * 100}% final, rounded to 2 decimals</div></div>
        <button class="secondary" onclick="exportMyGradesCsv()">Export report ↓</button>
      </div>
      ${gradeRows()}
      <p class="sub" style="margin-top:14px">Grades are loaded live from the StudyTrack database through the REST API.</p>
    </div>

    <div class="chart-grid">
      <div class="panel">
        <h2>Grades by subject</h2>
        <div class="sub">Green bars meet the passing grade; red bars need attention</div>
        <div class="chart-box"><canvas id="myGradesBar"></canvas></div>
      </div>
      <div class="panel">
        <h2>Pass / needs attention</h2>
        <div class="sub">Share of your subjects graded ${PASSING_GRADE.toFixed(2)} or better</div>
        <div class="chart-box"><canvas id="myGradesPie"></canvas></div>
      </div>
    </div>`;
}

/* --- Class Schedule --- */
function schedulePage() {
  return `
    ${pageHeader('Class Schedule', 'Keep track of classes, rooms, and weekly sessions.')}
    <div class="panel">
      <div class="panel-head">
        <div><h2>Weekly classes</h2><div class="sub">${SCHOOL_YEAR}</div></div>
        <button class="secondary" onclick="exportScheduleCsv()">Export schedule ↓</button>
      </div>
      ${scheduleItems(schedule)}
    </div>`;
}

/* --- Announcements --- */
function announcementsPage() {
  const items = announcements.map(a => `
    <div class="notice notice-clickable" role="button" tabindex="0" onclick="showAnnouncement(${a.id})">
      <div class="notice-icon">◉</div>
      <div><strong>${a.title}</strong><p>${a.body}</p><div class="sub">${a.by} · ${a.date}</div>
        ${currentRole === 'Administrator' ? `<button class="link danger-link" type="button" onclick="event.stopPropagation(); deleteAnnouncement(${a.id})">Delete</button>` : ''}
      </div>
    </div>`).join('') || '<div class="empty">No announcements yet.</div>';

  const toolbar = isStaff()
    ? '<div class="toolbar"><span></span><button class="primary" type="button" onclick="openPostAnnouncement()">＋ Post announcement</button></div>'
    : '';

  return `
    ${pageHeader('Announcements', 'School updates and important messages in one place.')}
    ${toolbar}
    <div class="panel">${items}</div>`;
}

/* --- Notifications --- */
function notificationIcon(n) {
  if (n.type === 'Grade') return n.title.startsWith('Passed') ? '✓' : '!';
  return { Assignment: '▤', Announcement: '◉' }[n.type] || '•';
}

function notificationsPage() {
  const unread = notifications.filter(n => !n.isRead).length;
  const items = notifications.map(n => `
    <div class="notice notice-clickable${n.isRead ? '' : ' unread'}" role="button" tabindex="0" onclick="openNotification(${n.id})">
      <div class="notice-icon">${notificationIcon(n)}</div>
      <div><strong>${n.title}</strong>${n.isRead ? '' : ' <span class="tag warn">New</span>'}<p>${n.message}</p><time>${formatDateTime(n.createdAt)}</time></div>
    </div>`).join('') || '<div class="empty">You have no notifications yet.</div>';

  return `
    ${pageHeader('Notifications', 'Automatic updates about grades, assignments, and school notices.')}
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2>Recent notifications${unread ? ` · ${unread} unread` : ''}</h2>
          <div class="sub">Grade status alerts are triggered when a teacher saves a grade.</div>
        </div>
        <button class="link" type="button" onclick="markAllNotificationsRead()">Mark all as read</button>
      </div>
      ${items}
    </div>`;
}

function showTextModal(title, message, meta = '') {
  const old = document.getElementById('readableModal');
  if (old) old.remove();
  const overlay = document.createElement('div');
  overlay.id = 'readableModal';
  overlay.className = 'modal-backdrop';
  const modal = document.createElement('div');
  modal.className = 'modal readable-modal';
  modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true');
  const close = document.createElement('button');
  close.className = 'modal-close secondary'; close.type = 'button'; close.textContent = '✕';
  close.addEventListener('click', () => overlay.remove());
  const heading = document.createElement('h2'); heading.textContent = title;
  const details = document.createElement('div'); details.className = 'sub'; details.textContent = meta;
  const body = document.createElement('p'); body.className = 'readable-message'; body.textContent = message;
  modal.append(close, heading, details, body); overlay.appendChild(modal); document.body.appendChild(overlay);
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
}
function showAnnouncement(id) {
  const item = announcements.find(a => Number(a.id) === Number(id));
  if (item) showTextModal(item.title, item.body, `${item.by} · ${item.date}`);
}
async function openNotification(id) {
  const item = notifications.find(n => Number(n.id) === Number(id));
  if (!item) return;
  showTextModal(item.title, item.message, `${item.type} · ${formatDateTime(item.createdAt)}`);
  if (!item.isRead) {
    try {
      await StudyTrackAPI.markNotificationRead(id);
      item.isRead = true; updateNotificationBadge();
      const notice = document.querySelector(`[onclick="openNotification(${Number(id)})"]`);
      if (notice) notice.classList.remove('unread');
    } catch (err) { toast(err.message); }
  }
}
/* --- Assignments (Google Classroom style) ---
   Students: To do · Finished · Late uploaded · Closed.   Teachers / administrators: Due soon · Upcoming · Closed.
   Click any card to open it full-size: instructions, your work (upload) or everyone's submissions. */
const STUDENT_GROUPS = [
  { key: 'todo',     label: 'To do',         hint: 'Open assignments you have not handed in yet', icon: '▤' },
  { key: 'finished', label: 'Finished',      hint: 'Handed in on time',                           icon: '✓' },
  { key: 'late',     label: 'Late uploaded', hint: 'Handed in after the due date',                icon: '◷' },
  { key: 'closed',   label: 'Closed',        hint: 'Past the due date and nothing was handed in', icon: '✕' }
];
const STAFF_GROUPS = [
  { key: 'soon',     label: 'Due soon', hint: 'Due within the next few days', icon: '!' },
  { key: 'upcoming', label: 'Upcoming', hint: 'Due later',                    icon: '▤' },
  { key: 'closed',   label: 'Closed',   hint: 'The due date has passed',      icon: '✕' }
];
let assignmentFilter = 'all';
let assignmentModalDirty = false;

/* Which group a student's assignment belongs to */
function studentGroup(t, i) {
  const s = submissionOf(STUDENT_ACCOUNT_ID, i);
  if (s === 'Submitted') return 'finished';
  if (s === 'Late') return 'late';
  if (t.status === 'Closed' || s === 'Missing') return 'closed';
  return 'todo';
}
const staffGroup = t => (t.status === 'Due soon' ? 'soon' : t.status === 'Closed' ? 'closed' : 'upcoming');

/* How many students handed in / are late / are missing (teacher and admin cards) */
function staffCounts(i) {
  const list = students.map(s => submissionOf(s[0], i));
  const n = v => list.filter(x => x === v).length;
  return { total: list.length, handedIn: n('Submitted') + n('Late'), late: n('Late'), missing: n('Missing') };
}

function assignmentCard(t, i, group, icon) {
  let chips;
  if (isStaff()) {
    const c = staffCounts(i);
    chips = `<span class="tag muted">${c.handedIn}/${c.total} handed in</span>`
      + (c.late ? ` <span class="tag warn">${c.late} late</span>` : '')
      + (c.missing ? ` <span class="tag bad">${c.missing} missing</span>` : '');
  } else {
    const s = submissionOf(STUDENT_ACCOUNT_ID, i);
    chips = {
      finished: '<span class="tag good">Finished</span>',
      late:     '<span class="tag warn">Late uploaded</span>',
      closed:   `<span class="tag bad">${s === 'Missing' ? 'Missing' : 'Closed'}</span>`,
      todo:     t.status === 'Due soon' ? '<span class="tag warn">Due soon</span>' : '<span class="tag good">Assigned</span>'
    }[group];
  }
  const del = currentRole === 'Teacher'
    ? `<button class="link danger-link" type="button" onclick="event.stopPropagation(); deleteAssignment(${t.id})">Delete</button>` : '';
  const search = escapeHtml(`${unescapeHtml(t.name)} ${t.course} ${t.courseCode}`.toLowerCase());
  return `
    <div class="assignment-card ${group}" role="button" tabindex="0" data-search="${search}"
         onclick="openAssignmentDetail(${t.id})"
         onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openAssignmentDetail(${t.id}); }">
      <div class="ac-icon">${icon}</div>
      <div class="ac-main">
        <div class="ac-title">${t.name}</div>
        <div class="ac-sub">${escapeHtml(t.courseCode)} · ${escapeHtml(t.course)}</div>
      </div>
      <div class="ac-side">
        <div class="ac-due">Due ${t.due}</div>
        <div class="ac-chips">${chips}</div>
        ${del}
      </div>
    </div>`;
}

function assignmentsPage() {
  const isStudent = currentRole === 'Student';
  const toolbarButton = currentRole === 'Teacher' ? '<button class="primary" type="button" onclick="openPostAssignment()">＋ Post assignment</button>'
    : isStudent ? '<button class="primary" type="button" onclick="openReminderModal()">＋ Assignment reminder</button>'
    : '';                                           // administrators review assignments; only teachers post them

  const groups = isStudent ? STUDENT_GROUPS : STAFF_GROUPS;
  if (assignmentFilter !== 'all' && !groups.some(g => g.key === assignmentFilter)) assignmentFilter = 'all';

  const buckets = Object.fromEntries(groups.map(g => [g.key, []]));
  tasks.forEach((t, i) => buckets[isStudent ? studentGroup(t, i) : staffGroup(t)].push({ t, i }));

  const chips = [`<button type="button" class="chip" data-filter="all" onclick="setAssignmentFilter('all')">All <b>${tasks.length}</b></button>`]
    .concat(groups.map(g => `<button type="button" class="chip" data-filter="${g.key}" onclick="setAssignmentFilter('${g.key}')">${g.label} <b>${buckets[g.key].length}</b></button>`)).join('');

  const sections = groups.map(g => {
    const upcomingFirst = ['todo', 'soon', 'upcoming'].includes(g.key);          // open work: earliest deadline first; the rest: newest first
    const list = buckets[g.key].slice().sort((a, b) => (upcomingFirst ? 1 : -1) * a.t.dueDate.localeCompare(b.t.dueDate));
    return `
      <div class="assignment-section" data-group="${g.key}">
        <div class="as-head"><h3>${g.label}</h3><span class="count">${list.length}</span><span class="sub">${g.hint}</span></div>
        ${list.map(({ t, i }) => assignmentCard(t, i, g.key, g.icon)).join('')}
        <div class="as-empty" style="display:none">Nothing here yet.</div>
      </div>`;
  }).join('');

  return `
    ${pageHeader('Assignments', isStudent ? 'Your work, sorted by what you still need to do.' : 'Track academic activities, due dates, and who handed in.')}
    <div class="toolbar">
      <input class="search" id="taskSearch" placeholder="Search assignments…">
      ${toolbarButton}
    </div>
    ${isStudent ? reminderPanel() : ''}
    <div class="chip-row">${chips}</div>
    ${sections}
    <div class="empty" id="assignmentNoMatch" style="display:none"></div>`;
}

function setAssignmentFilter(key) {
  assignmentFilter = key;
  applyAssignmentView();
}

/* Shows the sections that match the chosen chip and the search box */
function applyAssignmentView() {
  const input = document.getElementById('taskSearch');
  const query = input ? input.value.trim().toLowerCase() : '';
  let shownTotal = 0, emptyNote = false;

  document.querySelectorAll('.assignment-section').forEach(section => {
    const inFilter = assignmentFilter === 'all' || assignmentFilter === section.dataset.group;
    const cards = [...section.querySelectorAll('.assignment-card')];
    let shown = 0;
    cards.forEach(card => {
      const match = inFilter && (!query || card.dataset.search.includes(query));
      card.style.display = match ? '' : 'none';
      if (match) shown++;
    });
    shownTotal += shown;
    const showEmpty = inFilter && assignmentFilter !== 'all' && !cards.length && !query;
    if (showEmpty) emptyNote = true;
    section.querySelector('.as-empty').style.display = showEmpty ? '' : 'none';
    section.style.display = !inFilter || (assignmentFilter === 'all' && !shown) ? 'none' : '';
  });

  document.querySelectorAll('.chip-row .chip').forEach(c => c.classList.toggle('active', c.dataset.filter === assignmentFilter));

  const none = document.getElementById('assignmentNoMatch');
  if (none) {
    none.textContent = tasks.length ? 'No assignments match your search.' : 'No assignments have been posted yet.';
    none.style.display = shownTotal === 0 && !emptyNote ? '' : 'none';
  }
}

function bindAssignmentView() {
  const input = document.getElementById('taskSearch');
  if (input) input.addEventListener('input', applyAssignmentView);
  applyAssignmentView();
}


/* ---- The big assignment window ---- */
function closeAssignmentModal(silent = false) {
  const modal = document.getElementById('assignmentModal');
  if (modal) modal.remove();
  document.removeEventListener('keydown', assignmentModalKeys);
  if (!silent && assignmentModalDirty) {
    assignmentModalDirty = false;
    if (currentPage === 'assignments') render('assignments', { refresh: false });      // the cards show the new counts / groups
  }
}
function assignmentModalKeys(e) {
  if (e.key === 'Escape' && !document.getElementById('filePreviewModal')) closeAssignmentModal();
}

const WORK_TYPES = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain', zip: 'application/zip'
};
const WORK_ACCEPT = '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip,.png,.jpg,.jpeg,.gif,.webp';
const WORK_MAX_MB = 5;

const fileExt = name => (String(name || '').split('.').pop() || '').toLowerCase();
const isImageName = name => ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(fileExt(name));
const fileIcon = name => (isImageName(name) ? '🖼' : '📄');
function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  return n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function workFileProblem(file) {
  if (!WORK_TYPES[fileExt(file.name)]) return 'This file type is not supported. Use a picture, PDF, Word, PowerPoint, Excel, text or ZIP file.';
  if (file.size > WORK_MAX_MB * 1024 * 1024) return `Please choose a file smaller than ${WORK_MAX_MB} MB.`;
  if (file.size === 0) return 'This file is empty.';
  return '';
}

function openAssignmentDetail(id) {
  const i = tasks.findIndex(t => Number(t.id) === Number(id));
  if (i < 0) { toast('That assignment is no longer available.'); return; }
  const t = tasks[i];
  closeAssignmentModal(true);

  const statusCls = t.status === 'Due soon' ? 'warn' : t.status === 'Closed' ? 'muted' : 'good';
  const overlay = document.createElement('div');
  overlay.id = 'assignmentModal';
  overlay.className = 'modal-backdrop';
  overlay.innerHTML = `
    <div class="modal assignment-modal" role="dialog" aria-modal="true" aria-labelledby="amTitle">
      <button class="modal-close secondary" type="button" id="amClose" aria-label="Close">✕</button>
      <div class="am-eyebrow">${escapeHtml(t.courseCode)} · ${escapeHtml(t.course)}</div>
      <h2 id="amTitle">${t.name}</h2>
      <div class="sub">${t.postedBy ? `Posted by ${escapeHtml(t.postedBy)} · ` : ''}Due ${formatLongDate(t.dueDate)}</div>
      <div class="am-chips"><span class="tag ${statusCls}">${t.status}</span></div>
      <div class="readable-message am-desc">${t.description || '<span class="sub">No instructions were added for this assignment.</span>'}</div>
      <div id="amBody"></div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener('mousedown', e => { if (e.target === overlay) closeAssignmentModal(); });
  document.getElementById('amClose').addEventListener('click', () => closeAssignmentModal());
  document.addEventListener('keydown', assignmentModalKeys);

  if (currentRole === 'Student') renderStudentWork(t, i); else renderStaffSubmissions(t, i);
}
const viewAssignmentSubmissions = openAssignmentDetail;       // older name, still works

/* Student: instructions + "Your work" (hand in, replace, unsubmit) */
function renderStudentWork(t, i) {
  const body = document.getElementById('amBody');
  const sid = STUDENT_ACCOUNT_ID;
  const meta = submissionMeta[`${t.id}:${sid}`];
  const fileName = meta && meta.fileName;
  const status = submissionOf(sid, i);
  const group = studentGroup(t, i);
  const tag = {
    finished: '<span class="tag good">Finished</span>',
    late:     '<span class="tag warn">Late uploaded</span>',
    closed:   `<span class="tag bad">${status === 'Missing' ? 'Missing' : 'Closed'}</span>`,
    todo:     '<span class="tag muted">Not handed in</span>'
  }[group];

  body.innerHTML = `
    <div class="am-work">
      <div class="am-work-head"><h3>Your work</h3>${tag}</div>
      ${fileName ? `
        <div class="am-file">
          <div class="am-file-icon">${fileIcon(fileName)}</div>
          <div class="am-file-main"><b>${escapeHtml(fileName)}</b><div class="sub">Handed in ${meta.submittedAt ? formatDateTime(meta.submittedAt) : ''}</div></div>
          <div class="am-file-actions">
            <button class="link" type="button" id="amView">View</button>
            <button class="link" type="button" id="amDownload">Download</button>
          </div>
        </div>` : '<div class="sub">You have not handed in anything yet.</div>'}
      <label class="am-drop" for="amFile">
        <input type="file" id="amFile" accept="${WORK_ACCEPT}">
        <span id="amFileText">＋ ${fileName ? 'Choose a replacement file or picture' : 'Choose a file or picture'}</span>
        <small>Picture, PDF, Word, PowerPoint, Excel, text or ZIP · up to ${WORK_MAX_MB} MB</small>
      </label>
      <div id="amPreview"></div>
      <div class="form-error" id="amError" role="alert"></div>
      ${t.status === 'Closed' ? '<div class="sub">The due date has passed. Work handed in now is marked Late.</div>' : ''}
      <div class="am-actions">
        ${fileName ? '<button class="secondary danger" type="button" id="amUnsubmit">Unsubmit</button>' : ''}
        <button class="primary" type="button" id="amSubmit" disabled>${fileName ? 'Replace file' : 'Hand in'}</button>
      </div>
    </div>`;

  let chosen = null, previewUrl = null;
  const errorBox = document.getElementById('amError');
  const submit = document.getElementById('amSubmit');

  if (fileName) {
    document.getElementById('amView').addEventListener('click', () => previewSubmissionFile(t.id, sid, fileName));
    document.getElementById('amDownload').addEventListener('click', async () => {
      try { await StudyTrackAPI.downloadSubmissionFile(t.id, sid, fileName); } catch (err) { toast(err.message); }
    });
    document.getElementById('amUnsubmit').addEventListener('click', async () => {
      if (!confirm('Unsubmit this work? Your file will be removed and the assignment goes back to "not handed in".')) return;
      try {
        await StudyTrackAPI.unsubmitAssignment(t.id);
        await loadAssignments();
        assignmentModalDirty = true;
        toast('Your work was unsubmitted.');
        openAssignmentDetail(t.id);
      } catch (err) { errorBox.textContent = err.message; }
    });
  }

  document.getElementById('amFile').addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    errorBox.textContent = '';
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    document.getElementById('amPreview').innerHTML = '';
    chosen = null; submit.disabled = true;
    if (!file) return;
    const problem = workFileProblem(file);
    if (problem) { errorBox.textContent = problem; e.target.value = ''; return; }
    chosen = file;
    document.getElementById('amFileText').textContent = `${file.name} · ${formatBytes(file.size)}`;
    if (isImageName(file.name)) {
      previewUrl = URL.createObjectURL(file);
      document.getElementById('amPreview').innerHTML = `<img class="am-thumb" src="${previewUrl}" alt="Preview of the picture you chose">`;
    }
    submit.disabled = false;
  });

  submit.addEventListener('click', async () => {
    if (!chosen) return;
    submit.disabled = true; submit.textContent = 'Uploading…';
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read this file.'));
        reader.readAsDataURL(chosen);
      });
      const result = await StudyTrackAPI.submitAssignmentFile(t.id, chosen.name, WORK_TYPES[fileExt(chosen.name)], String(dataUrl).split(',')[1]);
      await loadAssignments();
      assignmentModalDirty = true;
      toast(result.status === 'Late' ? 'Your work was handed in (marked Late).' : 'Your work was handed in.');
      openAssignmentDetail(t.id);
    } catch (err) {
      errorBox.textContent = err.message;
      submit.disabled = false; submit.textContent = fileName ? 'Replace file' : 'Hand in';
    }
  });
}

/* Teacher / administrator: everyone's submissions for this assignment */
async function renderStaffSubmissions(t, i) {
  const body = document.getElementById('amBody');
  body.innerHTML = '<div class="sub" style="margin-top:18px">Loading submissions…</div>';
  let result;
  try { result = await StudyTrackAPI.assignmentSubmissions(t.id); }
  catch (err) { body.innerHTML = `<div class="form-error" style="display:block;margin-top:18px">${escapeHtml(err.message)}</div>`; return; }

  const rows = result.submissions;
  const canEdit = currentRole === 'Teacher';
  const options = ['Submitted', 'Late', 'Missing', 'Pending'];

  const table = rows.map((sub, n) => `
    <tr data-row="${n}">
      <td><b>${escapeHtml(sub.studentName)}</b><div class="sub">${escapeHtml(sub.studentId)}</div></td>
      <td>${canEdit
        ? `<select class="am-status" data-row="${n}">${options.map(o => `<option${o === sub.status ? ' selected' : ''}>${o}</option>`).join('')}</select>`
        : submissionTag(sub.status)}</td>
      <td>${sub.submittedAt ? formatDateTime(sub.submittedAt) : '—'}</td>
      <td>${sub.fileName
        ? `<div class="am-file-name">${fileIcon(sub.fileName)} ${escapeHtml(sub.fileName)}</div>
           <button class="link" type="button" data-view="${n}">View</button>
           <button class="link" type="button" data-download="${n}">Download</button>`
        : '<span class="sub">No file</span>'}</td>
    </tr>`).join('') || '<tr><td colspan="4" class="empty">No enrolled students found.</td></tr>';

  body.innerHTML = `
    <div class="am-work">
      <div class="am-work-head"><h3>Submissions</h3><div class="am-counts" id="amCounts"></div></div>
      <div class="table-wrap">
        <table style="min-width:560px">
          <thead><tr><th>Student</th><th>Status</th><th>Handed in</th><th>File</th></tr></thead>
          <tbody>${table}</tbody>
        </table>
      </div>
      ${currentRole === 'Teacher' ? '<div class="am-actions"><button class="secondary danger" type="button" id="amDelete">Delete assignment</button></div>' : ''}
    </div>`;

  const counts = () => {
    const n = s => rows.filter(r => r.status === s).length;
    document.getElementById('amCounts').innerHTML =
      `<span class="tag good">${n('Submitted') + n('Late')} handed in</span> <span class="tag warn">${n('Late')} late</span> ` +
      `<span class="tag bad">${n('Missing')} missing</span> <span class="tag muted">${n('Pending')} pending</span>`;
  };
  counts();

  body.addEventListener('click', async e => {
    const view = e.target.closest('[data-view]');
    const download = e.target.closest('[data-download]');
    try {
      if (view) { const r = rows[view.dataset.view]; await previewSubmissionFile(t.id, r.studentId, r.fileName); }
      if (download) { const r = rows[download.dataset.download]; await StudyTrackAPI.downloadSubmissionFile(t.id, r.studentId, r.fileName); }
    } catch (err) { toast(err.message); }
  });

  body.addEventListener('change', async e => {
    const select = e.target.closest('.am-status');
    if (!select) return;
    const r = rows[select.dataset.row];
    select.disabled = true;
    try {
      await setSubmission(r.studentId, i, select.value);       // PUT /assignments/:id/submissions/:studentId
      r.status = select.value;
      assignmentModalDirty = true;
      counts();
      toast('Status updated.');
    } catch (err) {
      select.value = r.status;
      toast(err.message);
    }
    select.disabled = false;
  });

  const del = document.getElementById('amDelete');
  if (del) del.addEventListener('click', () => deleteAssignment(t.id));
}

/* Look at a handed-in picture or PDF without leaving the page (other file types are downloaded) */
async function previewSubmissionFile(assignmentId, studentId, fileName) {
  const ext = fileExt(fileName);
  if (!isImageName(fileName) && ext !== 'pdf') {
    await StudyTrackAPI.downloadSubmissionFile(assignmentId, studentId, fileName);
    return;
  }
  const blob = await StudyTrackAPI.fetchSubmissionFile(assignmentId, studentId);
  const url = URL.createObjectURL(new Blob([blob], { type: WORK_TYPES[ext] || blob.type }));

  const old = document.getElementById('filePreviewModal'); if (old) old.remove();
  const overlay = document.createElement('div');
  overlay.id = 'filePreviewModal';
  overlay.className = 'modal-backdrop preview-backdrop';
  overlay.innerHTML = `
    <div class="modal preview-modal" role="dialog" aria-modal="true">
      <button class="modal-close secondary" type="button" id="pvClose" aria-label="Close">✕</button>
      <h2>${escapeHtml(fileName)}</h2>
      <div class="preview-stage">${ext === 'pdf'
        ? `<iframe src="${url}" title="${escapeHtml(fileName)}"></iframe>`
        : `<img src="${url}" alt="${escapeHtml(fileName)}">`}</div>
      <div class="am-actions"><button class="secondary" type="button" id="pvDownload">Download</button></div>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => { overlay.remove(); URL.revokeObjectURL(url); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(); });
  document.getElementById('pvClose').addEventListener('click', close);
  document.getElementById('pvDownload').addEventListener('click', async () => {
    try { await StudyTrackAPI.downloadSubmissionFile(assignmentId, studentId, fileName); } catch (err) { toast(err.message); }
  });
}

async function deleteAssignment(id) {
  if (!confirm('Delete this assignment? Its submission records and uploaded work will be removed and cannot be recovered.')) return;
  try {
    await StudyTrackAPI.deleteAssignment(id);
    assignmentModalDirty = false;
    closeAssignmentModal(true);
    toast('Assignment deleted.');
    await render('assignments');
  } catch (err) { toast(err.message); }
}

/* ---- Downloads (CSV files open in Excel / Google Sheets) ---- */
function downloadCsv(fileName, rows) {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const blob = new Blob(['\ufeff' + rows.map(r => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/* My Grades → "Export report": the student's own subject results for the semester on screen */
function exportMyGradesCsv() {
  const rows = myGradeRows();
  const show = v => formatGrade(v) || '';
  const stats = studentStats();
  downloadCsv(`my_grades_${activeSemester}_semester.csv`, [
    ['StudyTrack grade report', semesterLabel(), SCHOOL_YEAR],
    ['Student', currentUser ? currentUser.fullName : '', STUDENT_ACCOUNT_ID || ''],
    [],
    ['Subject code', 'Subject', 'Instructor', 'Midterm', 'Final', 'Semester grade', 'Remarks'],
    ...rows.map(g => [g.code, g.course, g.teacher, show(g.midterm), show(g.final), show(g.grade),
      g.state === 'awaiting' ? g.note : gradeStatus(g.grade)]),
    [],
    ['General weighted average', stats.gwa === null ? '' : Number(stats.gwa).toFixed(2)]
  ]);
  toast('Your grade report was downloaded.');
}

/* Class Schedule → "Export schedule" */
function exportScheduleCsv() {
  if (!schedule.length) { toast('There are no classes to export yet.'); return; }
  downloadCsv('class_schedule.csv', [
    ['StudyTrack class schedule', SCHOOL_YEAR],
    [],
    ['Start time', 'Subject', 'Room', 'Days'],
    ...schedule.map(c => [c.time, c.name, c.room, c.days])
  ]);
  toast('Your class schedule was downloaded.');
}

/* ---- Assignment reminders (a student's own list, kept in this browser) ---- */
const reminderKey = () => `studytrack.reminders.${STUDENT_ACCOUNT_ID || 'student'}`;

function readReminders() {
  try { return JSON.parse(localStorage.getItem(reminderKey()) || '[]'); } catch (e) { return []; }
}
function writeReminders(list) {
  try { localStorage.setItem(reminderKey(), JSON.stringify(list)); } catch (e) { /* storage blocked: reminders just will not persist */ }
}

/* Reminders that still matter: the assignment exists and has not been handed in yet */
function activeReminders() {
  const open = new Map(tasks.map((t, i) => [t.id, { task: t, index: i }]));
  const all = readReminders();
  const kept = all.filter(r => {
    const hit = open.get(r.assignmentId);
    return hit && !['Submitted', 'Late'].includes(submissionOf(STUDENT_ACCOUNT_ID, hit.index));
  });
  if (kept.length !== all.length) writeReminders(kept);
  return kept.map(r => ({ ...r, task: open.get(r.assignmentId).task })).sort((a, b) => a.remindOn.localeCompare(b.remindOn));
}

function reminderPanel() {
  if (currentRole !== 'Student') return '';
  const list = activeReminders();
  if (!list.length) return '';
  const rows = list.map(r => {
    const due = r.remindOn <= appToday;
    return `
      <div class="reminder-row${due ? ' due' : ''}">
        <div><b>${r.task.name}</b> <span class="sub">· ${escapeHtml(r.task.courseCode)} · due ${r.task.due}</span>
          <div class="sub">${due ? 'Reminder is due now' : `Remind me on ${formatDate(r.remindOn)}`}</div></div>
        <button class="link danger-link" type="button" onclick="removeReminder(${r.assignmentId})">Remove</button>
      </div>`;
  }).join('');
  return `<div class="panel reminder-panel"><h2>My reminders</h2>${rows}</div>`;
}

function openReminderModal() {
  const open = tasks.map((t, i) => ({ t, i }))
    .filter(({ t, i }) => t.status !== 'Closed' && !['Submitted', 'Late'].includes(submissionOf(STUDENT_ACCOUNT_ID, i)));
  if (!open.length) { toast('You have no open assignments to be reminded about.'); return; }

  const first = open[0].t;
  const suggested = (() => {                       // the day before the due date, but never in the past
    const day = addDaysIso(first.dueDate, -1);
    return day < appToday ? appToday : day;
  })();

  openFormModal({
    title: 'Assignment reminder',
    intro: 'Pick an assignment and the day you want to be reminded. The reminder appears here and when you log in.',
    submitLabel: 'Set reminder',
    fields: [
      { name: 'assignmentId', label: 'Assignment', type: 'select', required: true, value: String(first.id),
        options: open.map(({ t }) => ({ value: String(t.id), label: `${unescapeHtml(t.name)} · ${t.courseCode} · due ${t.due}` })) },
      { name: 'remindOn', label: 'Remind me on', type: 'date', required: true, value: suggested }
    ],
    onSubmit: async values => {
      const id = Number(values.assignmentId);
      const task = tasks.find(t => t.id === id);
      if (!task) throw new Error('That assignment is no longer available.');
      if (values.remindOn < appToday) throw new Error('Choose today or a later date.');
      if (values.remindOn > task.dueDate) throw new Error('Choose a date on or before the due date.');
      writeReminders([...readReminders().filter(r => r.assignmentId !== id), { assignmentId: id, remindOn: values.remindOn }]);
      toast(`Reminder set for ${formatDate(values.remindOn)}.`);
      await render('assignments', { refresh: false });
    }
  });
}

async function removeReminder(assignmentId) {
  writeReminders(readReminders().filter(r => r.assignmentId !== assignmentId));
  toast('Reminder removed.');
  await render('assignments', { refresh: false });
}

/* After login: tell the student about reminders that have come due */
function checkDueReminders() {
  if (currentRole !== 'Student') return;
  const due = activeReminders().filter(r => r.remindOn <= appToday);
  if (!due.length) return;
  const first = due[0];
  toast(due.length === 1
    ? `Reminder: ${unescapeHtml(first.task.name)} is due ${first.task.due}.`
    : `Reminder: ${due.length} assignments need your attention (see Assignments).`);
}

async function markAllNotificationsRead() {
  try {
    await StudyTrackAPI.markAllNotificationsRead();                  // PATCH /notifications
    await render('notifications');
    toast('All notifications marked as read.');
  } catch (err) { toast(err.message); }
}

async function markNotificationRead(id) {
  try {
    await StudyTrackAPI.markNotificationRead(id);                    // PATCH /notifications/:id
    await render('notifications');
  } catch (err) { toast(err.message); }
}

async function deleteAnnouncement(id) {
  if (!confirm('Delete this announcement?')) return;
  try {
    await StudyTrackAPI.deleteAnnouncement(id);                      // DELETE /announcements/:id
    toast('Announcement deleted.');
    await render('announcements');
  } catch (err) { toast(err.message); }
}


/* --- Students (staff only) ---
   Teachers see one list. The Administrator sees the students separated by section (Section A, Section B). */
function studentRowHtml([id, name, section, status], withSection = true) {
  return `
    <tr>
      <td>${id}</td>
      <td><b>${name}</b></td>
      ${withSection ? `<td>${section}</td>` : ''}
      <td><span class="tag ${status === 'Active' ? 'good' : 'warn'}">${status}</span></td>
      <td id="act-${id}">${activityCell(id)}</td>
      <td><button class="link" onclick="openStudentDetails('${id}')">View details</button></td>
    </tr>`;
}

function adminStudentsPage() {
  const names = sectionNamesInUse();
  const blocks = names.map((name, i) => {
    const list = students.filter(s => s[2] === name);
    const active = list.filter(s => s[3] === 'Active').length;
    const rows = list.map(s => studentRowHtml(s, false)).join('');
    return `
      <div class="section-block sec-${i % 4} student-section">
        <div class="section-head">
          <h2>${sectionLetter(name)} — ${escapeHtml(name)}</h2>
          <span class="tag muted">${list.length} student${list.length === 1 ? '' : 's'} · ${active} active</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Student ID</th><th>Student name</th><th>Status</th><th>Activities</th><th>Action</th></tr></thead>
            <tbody>${rows}<tr class="no-match" style="display:none"><td colspan="5" class="empty">No students match your search in this section.</td></tr></tbody>
          </table>
        </div>
      </div>`;
  }).join('') || '<div class="panel"><div class="empty">No students have been added yet.</div></div>';

  return `
    ${pageHeader('Student Accounts', 'Students are listed separately for each section.')}
    <div class="toolbar">
      <input class="search" id="studentSearch" placeholder="Search students in all sections…">
      <button class="primary" onclick="openAddStudent()">＋ Add student</button>
    </div>
    ${blocks}`;
}

/* Search box for the sectioned list: filters every section's table at once */
function bindSectionSearch(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.addEventListener('input', () => {
    const query = input.value.toLowerCase();
    document.querySelectorAll('.student-section').forEach(block => {
      let shown = 0;
      block.querySelectorAll('tbody tr:not(.no-match)').forEach(row => {
        const match = row.textContent.toLowerCase().includes(query);
        row.style.display = match ? '' : 'none';
        if (match) shown++;
      });
      const none = block.querySelector('tr.no-match');
      if (none) none.style.display = shown ? 'none' : '';
    });
  });
}

function studentsPage() {
  if (currentRole === 'Administrator') return adminStudentsPage();

  const rows = students.map(s => studentRowHtml(s)).join('');

  return `
    ${pageHeader('Student Accounts', 'Review student account records and academic groups.')}
    <div class="toolbar">
      <input class="search" id="studentSearch" placeholder="Search students…">
      <button class="primary" onclick="openAddStudent()">＋ Add student</button>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Student ID</th><th>Student name</th><th>Section</th><th>Status</th><th>Activities</th><th>Action</th></tr></thead>
        <tbody id="studentBody">${rows}</tbody>
      </table>
    </div>`;
}

/* --- Academic Reports (staff only) ---
   The page shows the whole school first, then Section A and Section B each in their own block. */
const SECTION_COLORS = ['#7650d8', '#edaa45', '#168568', '#c2414b'];

function reportStudentRemark(st) {
  if (st.failed > 0)  return { cls: 'bad',  text: 'Has failed grade' };
  if (st.gwa === null) return { cls: 'warn', text: 'Not graded' };
  if (st.other > 0)   return { cls: 'warn', text: 'Incomplete records' };
  return { cls: 'good', text: 'Passed' };
}

function reportSectionBlock(sec, i) {
  const e = sec.entries;
  const stats = [
    statCard('Students', sec.students.total, `${sec.students.active} active · ${sec.students.pending} pending`, '♙'),
    statCard('Average grade', sec.average === null ? '—' : sec.average.toFixed(2), 'Lower is better · 1.00 is highest', '▤'),
    statCard('Passing grades', `${sec.passRate}%`, `${e.passed} passed · ${e.failed} failed`, '✓'),
    statCard('Needs review', `${e.failed + e.incomplete}`, `${e.failed} failed · ${e.incomplete} INC`, '!')
  ].join('');

  const rows = sec.studentList.map(st => {
    const r = reportStudentRemark(st);
    return `
      <tr>
        <td>${escapeHtml(st.id)}</td>
        <td><b>${escapeHtml(st.name)}</b></td>
        <td><span class="tag ${st.status === 'Active' ? 'good' : 'warn'}">${escapeHtml(st.status)}</span></td>
        <td>${adminGradeCell(st.gwa)}</td>
        <td>${st.passed}</td>
        <td>${st.failed}</td>
        <td><span class="tag ${r.cls}">${r.text}</span></td>
      </tr>`;
  }).join('') || '<tr><td colspan="7" class="empty">No students are enrolled in this section.</td></tr>';

  return `
    <div class="section-block sec-${i % SECTION_COLORS.length}">
      <div class="section-head">
        <h2>${sectionLetter(sec.section)} — ${escapeHtml(sec.section)}</h2>
        <span class="tag muted">${sec.students.total} student${sec.students.total === 1 ? '' : 's'}</span>
      </div>
      <div class="stats">${stats}</div>
      <div class="chart-grid even">
        <div class="panel">
          <h2>Average grade per subject</h2>
          <div class="sub">${sectionLetter(sec.section)} only · taller bar = better grade</div>
          <div class="chart-box"><canvas id="secBar-${i}"></canvas></div>
        </div>
        <div class="panel">
          <h2>Pass rate</h2>
          <div class="sub">Passed vs. failed grades in ${sectionLetter(sec.section)}</div>
          <div class="chart-box"><canvas id="secPie-${i}"></canvas></div>
        </div>
      </div>
      <div class="panel">
        <h2>${sectionLetter(sec.section)} students</h2>
        <div class="sub" style="margin-bottom:14px">Semester average (GWA) and results across all subjects</div>
        <div class="table-wrap">
          <table style="min-width:640px">
            <thead><tr><th>Student ID</th><th>Student name</th><th>Status</th><th>GWA</th><th>Passed</th><th>Failed</th><th>Remarks</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    </div>`;
}

function reportsPage() {
  const header = `${pageHeader('Academic Reports', 'Review a high-level summary of student performance, then each section on its own.')}${semesterTabs()}`;
  const o = reportData.overview;
  if (!o) {
    return `${header}<div class="panel"><div class="empty">The report is not available right now. Check that the server is running, then open this page again.</div></div>`;
  }

  const sum = o.summary, e = sum.entries;
  const stats = [
    statCard('Students', sum.students.total, o.bySection.map(s => `${sectionLetter(s.section)}: ${s.students.total}`).join(' · ') || 'Across all sections', '♙'),
    statCard('Passing grades', `${sum.passRate}%`, `${e.passed} passed · ${e.failed} failed`, '✓'),
    statCard('Needs review', `${e.failed}`, `Failed grades to follow up · ${e.incomplete} INC`, '!'),
    statCard('Courses', `${sum.courses}`, sum.average === null ? 'Subjects this semester' : `School average ${sum.average.toFixed(2)}`, '▤')
  ].join('');

  const notice = reportData.error
    ? `<div class="report-note">The server report could not be loaded (${escapeHtml(reportData.error)}), so these figures were calculated in your browser from the saved grades. Make sure the server is running and refresh to use the database report.</div>`
    : '';
  const noGrades = (e.passed + e.failed + e.incomplete + e.dropped + e.inProgress) === 0
    ? `<div class="report-note info">No grades have been entered for the ${semesterLabel()} yet, so the charts below are empty.</div>` : '';

  const subjectBars = o.courses.map(c => `
    <div class="report-row">
      <div class="report-row-head"><span>${escapeHtml(c.courseName)}</span><b>${formatGrade(c.classAverage ?? '')}</b></div>
      ${progressBar(c.classAverage)}
    </div>`).join('');

  const courseRows = o.courses.map(c => `
    <tr>
      <td>${escapeHtml(c.courseCode)}</td>
      <td><b>${escapeHtml(c.courseName)}</b><div class="sub">${escapeHtml(c.teacherName || '')}</div></td>
      <td>${adminGradeCell(c.classAverage)}</td>
      <td>${adminGradeCell(c.bestGrade)}</td>
      <td>${adminGradeCell(c.lowestGrade)}</td>
      <td>${c.passed}</td><td>${c.failed}</td><td>${c.incomplete + c.dropped}</td><td>${c.inProgress}</td>
    </tr>`).join('');

  return `
    ${header}
    ${notice}${noGrades}
    <div class="stats">${stats}</div>

    <h2 class="report-heading">All sections</h2>
    <div class="chart-grid">
      <div class="panel">
        <h2>Class average per subject</h2>
        <div class="sub">Semester grades, calculated by the database from the saved midterm and final grades</div>
        <div class="chart-box"><canvas id="reportSubjectBar"></canvas></div>
      </div>
      <div class="panel">
        <h2>Pass rate</h2>
        <div class="sub">Passed vs. failed grades (passing grade ${PASSING_GRADE.toFixed(2)})</div>
        <div class="chart-box"><canvas id="reportPassPie"></canvas></div>
      </div>
    </div>

    <div class="chart-grid even">
      <div class="panel">
        <h2>Section comparison</h2>
        <div class="sub">Average grade per subject, section by section (taller bar = better grade)</div>
        <div class="chart-box"><canvas id="reportSectionBar"></canvas></div>
      </div>
      <div class="panel">
        <h2>Results by section</h2>
        <div class="sub">How many passed, failed or are still open in each section</div>
        <div class="chart-box"><canvas id="reportSectionStack"></canvas></div>
      </div>
    </div>

    <div class="chart-grid even">
      <div class="panel">
        <h2>Midterm vs. final</h2>
        <div class="sub">Average midterm and final grade per subject (taller bar = better grade)</div>
        <div class="chart-box"><canvas id="reportMidFinal"></canvas></div>
      </div>
      <div class="panel">
        <h2>Grade distribution</h2>
        <div class="sub">How many semester grades fall in each range, per section</div>
        <div class="chart-box"><canvas id="reportDistribution"></canvas></div>
      </div>
    </div>

    <div class="panel">
      <h2>Performance by subject</h2>
      <div class="sub" style="margin-bottom:20px">Class average grade (lower is better)</div>
      ${subjectBars}
      <div class="table-wrap" style="margin:18px 0">
        <table style="min-width:720px">
          <thead><tr><th>Code</th><th>Subject / Instructor</th><th>Class avg.</th><th>Best</th><th>Lowest</th><th>Passed</th><th>Failed</th><th>INC / DRP</th><th>In progress</th></tr></thead>
          <tbody>${courseRows}</tbody>
        </table>
      </div>
      <button class="primary" type="button" onclick="exportReportCsv()">⬇ Export report (CSV)</button>
    </div>

    <h2 class="report-heading">By section</h2>
    ${o.bySection.map(reportSectionBlock).join('')}`;
}

/* Download the report (subjects + every student, grouped by section) as a CSV file */
function exportReportCsv() {
  const o = reportData.overview;
  if (!o) { toast('There is no report to export yet.'); return; }
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const f = g => (g === null || g === undefined ? '' : Number(g).toFixed(2));
  const nameOf = Object.fromEntries(o.courses.map(c => [c.courseCode, c.courseName]));

  const lines = [
    ['StudyTrack academic report', semesterLabel(), SCHOOL_YEAR],
    [],
    ['Subject code', 'Subject', 'Section', 'Class average', 'Midterm average', 'Final average', 'Passed', 'Failed'],
    ...o.courses.map(c => [c.courseCode, c.courseName, 'All sections', f(c.classAverage), f(c.midtermAverage), f(c.finalAverage), c.passed, c.failed]),
    ...o.bySection.flatMap(sec => sec.courses.map(c =>
      [c.courseCode, nameOf[c.courseCode], sec.section, f(c.average), f(c.midtermAverage), f(c.finalAverage), c.passed, c.failed])),
    [],
    ['Student ID', 'Student name', 'Section', 'Status', 'GWA', 'Passed', 'Failed', 'Other'],
    ...o.bySection.flatMap(sec => sec.studentList.map(st =>
      [st.id, st.name, sec.section, st.status, f(st.gwa), st.passed, st.failed, st.other]))
  ];

  const blob = new Blob(['\ufeff' + lines.map(row => row.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `studytrack_academic_report_${activeSemester}_semester.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
  toast('Exported the academic report.');
}


/* ACTIVITY SUBMISSIONS (submitted / late / missing)
   -------------------------------------------------------------------------- */
function isClosedTask(task) {
  return task.status === 'Closed';
}

function submissionOf(studentId, taskIndex) {
  return (editableSubmissions[studentId] || [])[taskIndex] || 'Pending';
}

/* PUT /assignments/:id/submissions/:studentId – the screen is only updated after the server confirmed */
async function setSubmission(studentId, taskIndex, status) {
  const result = await StudyTrackAPI.setSubmission(tasks[taskIndex].id, studentId, status);
  if (!editableSubmissions[studentId]) editableSubmissions[studentId] = tasks.map(() => 'Pending');
  editableSubmissions[studentId][taskIndex] = result.status;
}

function submissionTag(status) {
  const cls = { Submitted: 'good', Late: 'warn', Missing: 'bad', Pending: 'muted' }[status] || 'muted';
  return `<span class="tag ${cls}">${status}</span>`;
}

function activitySummary(studentId) {
  const list = tasks.map((t, i) => submissionOf(studentId, i));
  const n = s => list.filter(x => x === s).length;
  return { total: list.length, submitted: n('Submitted') + n('Late'), late: n('Late'), missing: n('Missing'), pending: n('Pending') };
}

/* The "Activities" cell of the Students table */
function activityCell(studentId) {
  const s = activitySummary(studentId);
  const tag = s.missing
    ? `<span class="tag bad">${s.missing} missing</span>`
    : '<span class="tag good">Up to date</span>';
  const late = s.late ? ` · ${s.late} late` : '';
  return `${tag}<div class="sub">${s.submitted} of ${s.total} submitted${late}</div>`;
}


/* 7. MANAGE GRADES (editable grade sheet)
   -------------------------------------------------------------------------- */

/* --- Parse what the teacher typed into one grade cell ---
   Accepts:  a college grade (1.75)  ·  a percentage (88 → 1.75)  ·  INC  ·  DRP  ·  blank */
function parseGradeInput(raw) {
  const text = String(raw ?? '').trim().toUpperCase().replace(',', '.');
  if (text === '') return { type: 'empty' };

  if (text === 'INC' || text === 'I')                       return { type: 'ok', value: 'INC' };
  if (text === 'DRP' || text === 'DROP' || text === 'W')    return { type: 'ok', value: 'DRP' };

  if (!/^\d+(\.\d*)?$/.test(text)) return { type: 'invalid', msg: 'Use a grade, a percentage, INC or DRP' };
  if ((text.split('.')[1] || '').length > 2) return { type: 'invalid', msg: 'Use at most 2 decimals (e.g. 1.15)' };

  const n = Number(text);
  if (n >= 6 && n <= 100) return { type: 'ok', value: percentToGrade(n), fromPercent: n };   // 88 → 1.75
  if (n >= 1 && n <= PASSING_GRADE) return { type: 'ok', value: Number(n.toFixed(2)) };       // 1.00 – 3.00, any decimal
  if (n === 5) return { type: 'ok', value: 5 };                                               // failed
  return { type: 'invalid', msg: 'Enter 1.00 – 3.00 (e.g. 1.15) or 5.00 for a failed grade' };
}

let sheetDirty = false;                 // true while there are unsaved edits
let lastSheetChoice = { section: null, subject: null };

function showGradeMessage(html) {
  document.getElementById('bulkGradeMessage').innerHTML = html;
}

/* --- One grade cell: a typing box (suggestions pop up while typing) --- */
function renderGradeControl(studentId, studentName, rawValue, term) {
  const parsed = parseGradeInput(rawValue);
  const shown  = parsed.type === 'ok' ? formatGrade(parsed.value) : String(rawValue ?? '');
  const label  = term === 'midterm' ? 'Midterm' : 'Final';
  return `<input class="grade-input bulk-grade-value" type="text" inputmode="decimal" autocomplete="off"
                 aria-label="${label} grade for ${studentName}" data-student="${studentId}" data-term="${term}" value="${shown}">`;
}

/* ==========================================================================
   STUDENT DETAILS (opened from Students → "View details")
   ========================================================================== */
let detailReturnFocus = null;
let modalStudentId = null;

function closeStudentDetails() {
  const overlay = document.getElementById('studentModal');
  if (!overlay) return;
  StudyTrackCharts.destroyAll();
  overlay.remove();
  document.removeEventListener('keydown', handleModalKeys);
  if (detailReturnFocus) detailReturnFocus.focus();
}

function handleModalKeys(e) {
  if (e.key === 'Escape') closeStudentDetails();
}

function initialsOf(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
}

/* Rows of the Activities table in the details window */
function activityRowsHtml(studentId) {
  return tasks.map((t, i) => {
    const status = submissionOf(studentId, i);
    let cell;
    if (currentRole === 'Teacher') {
      const options = SUBMISSION_STATUSES                       // every status is available for every activity
        .map(o => `<option${o === status ? ' selected' : ''}>${o}</option>`).join('');
      cell = `<select class="act-select ${status.toLowerCase()}" data-i="${i}" aria-label="Status of ${t.name}">${options}</select>`;
    } else {
      cell = submissionTag(status);
    }
    return `<tr><td><b>${t.name}</b></td><td>${t.course}</td><td>${t.due}</td><td>${cell}</td></tr>`;
  }).join('');
}

/* Tags under the student's name: account status + grade and activity warnings */
function modalFlagsHtml(studentId) {
  const info = students.find(s => s[0] === studentId);
  const record = editableBulkGrades.find(r => r.id === studentId);
  const values = grades.map(g => gradeOf(record, g.course));
  const count = s => values.filter(v => gradeStatus(v) === s).length;
  const act = activitySummary(studentId);
  const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

  const tags = [`<span class="tag ${info[3] === 'Active' ? 'good' : 'warn'}">${info[3]}</span>`];
  if (count('Failed'))     tags.push(`<span class="tag bad">${plural(count('Failed'), 'failed subject')}</span>`);
  if (count('Incomplete')) tags.push(`<span class="tag warn">${count('Incomplete')} INC</span>`);
  if (count('Dropped'))    tags.push(`<span class="tag warn">${count('Dropped')} dropped</span>`);
  if (act.missing)         tags.push(`<span class="tag bad">${plural(act.missing, 'missing activity').replace('activitys', 'activities')}</span>`);
  if (act.late)            tags.push(`<span class="tag warn">${act.late} late</span>`);
  if (!count('Failed') && !count('Incomplete') && !count('Dropped') && !act.missing && count('Passed') === grades.length) tags.push('<span class="tag good">Passed all subjects</span>');
  return tags.join(' ');
}

function openStudentDetails(studentId) {
  const info = students.find(s => s[0] === studentId);
  if (!info) return;
  const [id, name, section, status] = info;
  modalStudentId = id;
  const record = editableBulkGrades.find(r => r.id === id);
  const mates  = editableBulkGrades.filter(r => r.section === section);

  const values  = grades.map(g => gradeOf(record, g.course));
  const gwa     = averageGrade(values);
  const count   = s => values.filter(v => gradeStatus(v) === s).length;
  const program = section.split(' ')[0];                       // "BSIT 2A" → "BSIT"
  const year    = (section.match(/\d/) || ['?'])[0];           // "BSIT 2A" → 2

  const rows = grades.map((g, i) => {
    const avg = averageGrade(mates.map(m => gradeOf(m, g.course)));
    const e = termEntry(record, g.course);
    const calc = computeSemesterGrade(e.midterm, e.final);
    return `<tr>
      <td><b>${g.code}</b></td>
      <td>${g.course}<div class="sub">${g.teacher}</div></td>
      <td>${adminGradeCell(e.midterm)}</td>
      <td>${adminGradeCell(e.final)}</td>
      <td>${adminGradeCell(values[i])}</td>
      <td>${semesterTag(calc)}</td>
      <td>${avg === null ? '—' : avg.toFixed(2)}</td>
    </tr>`;
  }).join('');

  const staffAction = currentRole === 'Teacher'
    ? `<button class="primary" type="button" onclick="openStudentInGrades('${id}')">✎ Open in grade sheet</button>`
    : `<button class="primary" type="button" onclick="openStudentInGrades('${id}')">▤ Open in Grade Records</button>`;

  /* Staff controls: change the account status (PATCH) – administrators can also delete (DELETE) */
  const statusOptions = ['Active', 'Pending', 'Inactive'].map(o => `<option${o === status ? ' selected' : ''}>${o}</option>`).join('');
  const staffControls = `
    <label class="modal-status">Account status
      <select id="modalStatus">${statusOptions}</select></label>
    <button class="secondary" type="button" id="modalSaveStatus">Update status</button>
    ${currentRole === 'Administrator' ? '<button class="secondary danger" type="button" id="modalDelete">Delete student</button>' : ''}`;

  closeStudentDetails();                                         // make sure only one is open
  detailReturnFocus = document.activeElement;

  const overlay = document.createElement('div');
  overlay.id = 'studentModal';
  overlay.className = 'modal-backdrop';
  overlay.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalName">
      <button class="modal-close secondary" type="button" aria-label="Close" id="modalClose">✕</button>

      <div class="modal-head">
        <div class="modal-avatar">${initialsOf(name)}</div>
        <div>
          <h2 id="modalName">${name}</h2>
          <div class="sub">${id} · ${section}</div>
          <div class="modal-flags" id="modalFlags">${modalFlagsHtml(id)}</div>
        </div>
      </div>

      <div class="modal-stats">
        <div><span>GWA</span><b>${gwa === null ? '—' : gwa.toFixed(2)}</b><small>Lower is better</small></div>
        <div><span>Passed</span><b>${count('Passed')} / ${grades.length}</b><small>Subjects</small></div>
        <div><span>Failed</span><b>${count('Failed')}</b><small>Subjects</small></div>
        <div><span>INC / Dropped</span><b>${count('Incomplete') + count('Dropped')}</b><small>Subjects</small></div>
      </div>

      <div class="modal-grid">
        <div>
          <h3>Profile</h3>
          <dl class="profile">
            <dt>Student ID</dt><dd>${id}</dd>
            <dt>Program</dt><dd>${program}</dd>
            <dt>Year level</dt><dd>Year ${year}</dd>
            <dt>Section</dt><dd>${section}</dd>
            <dt>Account status</dt><dd>${status}</dd>
            <dt>Semester</dt><dd>${semesterLabel()} · ${SCHOOL_YEAR}</dd>
          </dl>
        </div>
        <div>
          <h3>Grades by subject</h3>
          <div class="chart-box" style="height:190px;margin-top:6px"><canvas id="detailBar"></canvas></div>
        </div>
      </div>

      <h3>Subject grades · ${semesterLabel()}</h3>
      ${semesterTabs()}
      <div class="table-wrap">
        <table style="min-width:680px">
          <thead><tr><th>Code</th><th>Subject / Instructor</th><th>Midterm</th><th>Final</th><th>Semester grade</th><th>Remarks</th><th>Section avg.</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>

      <h3>Activities</h3>
      <div class="table-wrap">
        <table style="min-width:520px">
          <thead><tr><th>Activity</th><th>Course</th><th>Due</th><th>${currentRole === 'Teacher' ? 'Status (you can update)' : 'Status'}</th></tr></thead>
          <tbody id="modalActivities">${activityRowsHtml(id)}</tbody>
        </table>
      </div>

      <div class="modal-actions">
        <button class="secondary" type="button" id="modalDone">Close</button>
        ${staffControls}
        ${staffAction}
      </div>
    </div>`;

  document.body.appendChild(overlay);
  overlay.addEventListener('mousedown', e => { if (e.target === overlay) closeStudentDetails(); });
  document.getElementById('modalClose').addEventListener('click', closeStudentDetails);
  document.getElementById('modalDone').addEventListener('click', closeStudentDetails);
  document.addEventListener('keydown', handleModalKeys);
  document.getElementById('modalClose').focus();

  /* Teacher changes an activity status → PUT to the server, then refresh the tags and the Students table cell */
  overlay.addEventListener('change', async e => {
    if (!e.target.matches('.act-select')) return;
    const select = e.target;
    const index = Number(select.dataset.i);
    const previous = submissionOf(id, index);
    try {
      await setSubmission(id, index, select.value);
    } catch (err) {
      select.value = previous;                                     // the server said no – put the old value back
      toast(err.message);
      return;
    }
    select.className = `act-select ${select.value.toLowerCase()}`;
    document.getElementById('modalFlags').innerHTML = modalFlagsHtml(id);
    const cell = document.getElementById(`act-${id}`);
    if (cell) cell.innerHTML = activityCell(id);
    toast('Activity status updated.');
  });

  /* PATCH /students/:id */
  document.getElementById('modalSaveStatus').addEventListener('click', async () => {
    try {
      const updated = await StudyTrackAPI.updateStudent(id, { status: document.getElementById('modalStatus').value });
      info[3] = updated.status;
      toast(`Account status set to ${updated.status}.`);
      await render(currentPage, { refresh: false });               // refresh the table behind the window …
      openStudentDetails(id);                                      // … and reopen it (render clears the chart)
    } catch (err) { toast(err.message); }
  });

  /* DELETE /students/:id  (administrator only) */
  const deleteBtn = document.getElementById('modalDelete');
  if (deleteBtn) deleteBtn.addEventListener('click', async () => {
    if (!confirm(`Delete ${unescapeHtml(name)} (${id}) and all of their grades and submissions? This cannot be undone.`)) return;
    try {
      await StudyTrackAPI.deleteStudent(id);
      closeStudentDetails();
      detailReturnFocus = null;
      toast('Student deleted.');
      await render(currentPage);
    } catch (err) { toast(err.message); }
  });

  /* chart: this student's grades (INC / DRP / blank are left out) */
  StudyTrackCharts.bar('detailBar', {
    labels:   grades.map(g => g.code),
    values:   values.map(v => (isNumericGrade(v) ? v : null)),
    passMark: PASSING_GRADE,
    college:  true,
    label:    'Grade'
  });
}

/* Jump from the details window to the grade sheet / records, pre-filtered to this student */
async function openStudentInGrades(studentId) {
  const info = students.find(s => s[0] === studentId);
  closeStudentDetails();
  detailReturnFocus = null;
  await render('managegrades');
  if (!info) return;

  if (currentRole === 'Administrator') {
    document.getElementById('adminSearch').value = info[0];
    drawAdminGradeTable();
  } else {
    const sec = document.getElementById('bulkSection');
    sec.value = info[2];
    drawBulkGradeSheet();
    const box = document.querySelector(`.bulk-grade-value[data-student="${studentId}"]`);
    if (box) { box.scrollIntoView({ block: 'center' }); box.focus(); }
  }
}


/* ==========================================================================
   ADMINISTRATOR VIEW — read-only review of academic records
   ========================================================================== */
let adminView = { cols: [], rows: [] };      // what is currently shown (used by Export)

function adminGradesPage() {
  const all = editableBulkGrades;
  const everyGrade = all.flatMap(r => grades.map(g => gradeOf(r, g.course)));
  const cs = classStats();
  const subjectOpts = '<option value="all">All subjects</option>' +
    grades.map(g => `<option value="${g.course}">${g.code} — ${g.course}</option>`).join('');

  return `
    ${pageHeader('Grade Records', 'Review midterm, final and semester grades across all sections. View only — grades are entered by teachers.')}
    ${semesterTabs()}

    <div class="stats">
      ${statCard('Students', all.length, 'In the grade records', '♙')}
      ${statCard('School GWA', formatGrade(averageGrade(everyGrade)) || '—', 'Lower is better · 1.00 is highest', '▤')}
      ${statCard('Pass rate', `${cs.rate}%`, `${cs.pass} passed · ${cs.fail} failed`, '✓')}
      ${statCard('Needs follow-up', `${cs.fail + all.flatMap(r => grades.map(g => gradeOf(r, g.course))).filter(v => v === 'INC').length}`, 'Failed grades and INC', '!')}
    </div>

    <div class="panel">
      <div class="admin-filters">
        <label>Section
          <select id="adminSection">
            <option value="all">All sections (shown separately)</option>
            ${sectionNamesInUse().map(n => `<option value="${escapeHtml(n)}">${sectionLetter(n)} — ${escapeHtml(n)}</option>`).join('')}
          </select>
        </label>
        <label>Subject<select id="adminSubject">${subjectOpts}</select></label>
        <label>Remarks
          <select id="adminStatus">
            <option value="all">All</option>
            <option>Passed</option><option>Failed</option><option>Incomplete</option>
            <option>Dropped</option><option>In progress</option><option>Not graded</option>
          </select>
        </label>
        <label class="grow">Search<input class="search" id="adminSearch" placeholder="Student name or ID…" style="width:100%;margin-top:6px"></label>
        <button class="secondary" id="adminExport" type="button">⬇ Export CSV</button>
      </div>

      <div id="adminTables"></div>
      <div class="grade-save-note" id="adminCount"></div>
      <div class="grade-save-note">Records are read live from the database. Administrators can review and export them but not edit them — grades are entered by teachers.</div>
    </div>`;
}

/* One grade cell, colored by result */
function adminGradeCell(g) {
  if (g === undefined || g === null || g === '') return '<span class="gcell none">—</span>';
  const s = gradeStatus(g);
  const cls = s === 'Passed' ? 'good' : s === 'Failed' ? 'bad' : 'warn';
  return `<span class="gcell ${cls}">${formatGrade(g)}</span>`;
}

/* Overall remark for a student across the visible subjects */
function overallRemark(values) {
  const st = values.map(gradeStatus);
  if (st.includes('Failed'))     return { cls: 'bad',  text: 'Has failed grade' };
  if (st.includes('Incomplete')) return { cls: 'warn', text: 'Has INC' };
  if (st.includes('Dropped'))    return { cls: 'warn', text: 'Has dropped subject' };
  if (st.every(s => s === 'Not graded')) return { cls: 'warn', text: 'Not graded' };
  if (st.includes('Not graded')) return { cls: 'warn', text: 'Incomplete records' };
  return { cls: 'good', text: 'Passed' };
}

/* One student's row in the grade records table */
function adminRowHtml(r, cols, single) {
  const lead = `<td>${r.id}</td><td><b>${r.name}</b></td>`;
  if (single) {
    const e = termEntry(r, cols[0].course);
    const calc = computeSemesterGrade(e.midterm, e.final);
    return `<tr>${lead}<td>${adminGradeCell(e.midterm)}</td><td>${adminGradeCell(e.final)}</td>
      <td>${adminGradeCell(calc.value)}</td><td>${semesterTag(calc)}</td></tr>`;
  }
  const vals = cols.map(c => gradeOf(r, c.course));
  const remark = overallRemark(vals);
  return `<tr>${lead}${vals.map(v => `<td>${adminGradeCell(v)}</td>`).join('')}
    <td><b>${formatGrade(averageGrade(vals)) || '—'}</b></td>
    <td><span class="tag ${remark.cls}">${remark.text}</span></td></tr>`;
}

function drawAdminGradeTable() {
  const section = document.getElementById('adminSection').value;
  const subject = document.getElementById('adminSubject').value;
  const status  = document.getElementById('adminStatus').value;
  const query   = document.getElementById('adminSearch').value.trim().toLowerCase();

  const cols   = subject === 'all' ? grades : grades.filter(g => g.course === subject);
  const single = cols.length === 1;
  const names  = section === 'all' ? sectionNamesInUse() : [section];

  const matching = editableBulkGrades
    .filter(r => !query || `${r.name} ${r.id}`.toLowerCase().includes(query))
    .filter(r => status === 'all' || cols.some(c => semesterStatus(r, c.course) === status));

  const head = single
    ? '<tr><th>Student ID</th><th>Student name</th><th>Midterm</th><th>Final</th><th>Semester grade</th><th>Remarks</th></tr>'
    : `<tr><th>Student ID</th><th>Student name</th>${cols.map(c => `<th title="${c.course}">${c.code}</th>`).join('')}<th>GWA</th><th>Remarks</th></tr>`;
  const width = single ? 6 : cols.length + 4;

  /* Each section gets its own table, so Section A and Section B are never mixed together */
  const shown = [];
  document.getElementById('adminTables').innerHTML = names.map((name, i) => {
    const rows = matching.filter(r => r.section === name);
    shown.push(...rows);
    const avg = averageGrade(rows.flatMap(r => cols.map(c => gradeOf(r, c.course))));
    return `
      <div class="section-block sec-${i % 4}">
        <div class="section-head">
          <h2>${sectionLetter(name)} — ${escapeHtml(name)}</h2>
          <span class="tag muted">${rows.length} student${rows.length === 1 ? '' : 's'} · average ${avg === null ? '—' : avg.toFixed(2)}</span>
        </div>
        <div class="table-wrap">
          <table style="min-width:${single ? 560 : 760}px">
            <thead>${head}</thead>
            <tbody>${rows.map(r => adminRowHtml(r, cols, single)).join('') || `<tr><td colspan="${width}" class="empty">No records match these filters in this section.</td></tr>`}</tbody>
          </table>
        </div>
      </div>`;
  }).join('') || '<div class="empty">No sections to show.</div>';

  adminView = { cols, rows: shown };       // the CSV export follows what is on screen (Section A first, then Section B)

  const avg = averageGrade(shown.flatMap(r => cols.map(c => gradeOf(r, c.course))));
  document.getElementById('adminCount').textContent =
    `${semesterLabel()} · Showing ${shown.length} student${shown.length === 1 ? '' : 's'} · Average semester grade of the rows shown: ${avg === null ? '—' : avg.toFixed(2)}`;
}

/* Download what is on screen as a CSV file (opens in Excel / WPS) */
function exportAdminCsv() {
  const { cols, rows } = adminView;
  const single = cols.length === 1;
  const esc = v => `"${unescapeHtml(String(v ?? '')).replace(/"/g, '""')}"`;

  const head = single
    ? ['Student ID', 'Student name', 'Section', 'Semester', 'Midterm', 'Final', 'Semester grade', 'Remarks']
    : ['Student ID', 'Student name', 'Section', 'Semester', ...cols.map(c => c.code), 'GWA', 'Remarks'];

  const lines = rows.map(r => {
    const lead = [r.id, r.name, r.section, semesterLabel()];
    if (single) {
      const e = termEntry(r, cols[0].course);
      const calc = computeSemesterGrade(e.midterm, e.final);
      return [...lead, formatGrade(e.midterm), formatGrade(e.final), formatGrade(calc.value), calc.state === 'awaiting' ? 'In progress' : gradeStatus(calc.value)].map(esc).join(',');
    }
    const vals = cols.map(c => gradeOf(r, c.course));
    return [...lead, ...vals.map(formatGrade), formatGrade(averageGrade(vals)), overallRemark(vals).text].map(esc).join(',');
  });

  const blob = new Blob(['\ufeff' + [head.map(esc).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `studytrack_grade_records_${activeSemester}_semester.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
  toast('Exported grade records.');
}

function setupAdminGradeReview() {
  ['adminSection', 'adminSubject', 'adminStatus'].forEach(id => document.getElementById(id).addEventListener('change', drawAdminGradeTable));
  document.getElementById('adminSearch').addEventListener('input', drawAdminGradeTable);
  document.getElementById('adminExport').addEventListener('click', exportAdminCsv);
  drawAdminGradeTable();
}


/* --- Page template --- */
function manageGradesPage() {
  if (currentRole === 'Administrator') return adminGradesPage();

  const subjectOptions = grades.map(g => `<option value="${g.course}">${g.course}</option>`).join('');
  const fillOptions = [...VALID_GRADES.map(v => `<option value="${v}">${v.toFixed(2)}</option>`),
                       '<option value="INC">INC</option>', '<option value="DRP">DRP</option>'].join('');
  const scaleRows = GRADE_SCALE.map(s => `<tr><td>${s.range}</td><td><b>${s.grade.toFixed(2)}</b></td><td>${s.grade <= PASSING_GRADE ? 'Passed' : 'Failed'}</td></tr>`).join('');

  return `
    ${pageHeader('Manage Grades', 'Enter midterm and final grades. The semester grade is calculated for you.')}
    ${semesterTabs()}
    <div class="panel">
      <div class="bulk-tools">
        <label>Section
          <select id="bulkSection">
            <option value="BSIT 2A">Section A — BSIT 2A</option>
            <option value="BSIT 2B">Section B — BSIT 2B</option>
          </select>
        </label>
        <label>Subject<select id="bulkSubject">${subjectOptions}</select></label>
        <button class="secondary" id="resetBulkGrades" type="button">Reload from database</button>
      </div>

      <div class="quick-tools">
        <b>Quick fill</b>
        <select id="fillValue" aria-label="Grade to fill">${fillOptions}</select>
        <span>into the</span>
        <select id="fillTerm" aria-label="Column to fill">
          <option value="midterm">Midterm column</option>
          <option value="final">Final column</option>
        </select>
        <label class="check"><input type="checkbox" id="fillBlankOnly" checked> Empty rows only</label>
        <button class="secondary" id="applyFill" type="button">Apply to class</button>
        <button class="secondary" id="clearSheet" type="button">Clear column</button>
      </div>

      <div class="panel-head">
        <div>
          <h2 id="gradeSheetTitle">Grade sheet</h2>
          <div class="sub">Type any grade from <b>1.00 to 3.00</b> (like 1.12 or 2.24) or <b>5.00</b>. You can also type a percentage (88) or INC / DRP.</div>
        </div>
        <button class="primary" id="saveBulkGrades" type="button">Save all grades</button>
      </div>

      <div class="calc-note">
        <b>Automatic calculator:</b> Semester grade = Midterm × ${MIDTERM_WEIGHT * 100}% + Final × ${FINAL_WEIGHT * 100}%,
        rounded to 2 decimals (for example 1.12 and 1.25 give 1.19). A result above ${PASSING_GRADE.toFixed(2)} is recorded as 5.00 (Failed).
        INC or DRP in either term carries over to the semester grade.
      </div>

      <div class="grade-summary" id="gradeSummary"></div>

      <div class="table-wrap">
        <table style="min-width:900px">
          <thead><tr><th>#</th><th>Student ID</th><th>Student name</th><th>Midterm</th><th>Final</th><th>Semester grade</th><th>Remarks</th></tr></thead>
          <tbody id="bulkGradeBody"></tbody>
        </table>
      </div>

      <ul class="grade-tips">
        <li><b>Typing:</b> any grade with up to 2 decimals works (1.12, 2.24). Press <b>Enter</b> to go to the next student in the same column.</li>
        <li><b>Suggestions</b> are shortcuts: type 1 or 2 to see common grades, use <b>↑ ↓</b> to highlight one and <b>Enter</b> to pick it. <b>Esc</b> closes the list.</li>
        <li><b>Midterm period:</b> fill the Midterm column for the whole class. <b>Finals:</b> come back and fill the Final column. The semester grade appears once both are in.</li>
        <li>You can <b>paste a column</b> from Excel into any cell, or use <b>Quick fill</b>. Rows left blank stay "Not graded".</li>
      </ul>

      <details class="scale-box">
        <summary>View grading scale</summary>
        <table style="min-width:0;margin-top:10px"><thead><tr><th>Percentage</th><th>Grade</th><th>Remarks</th></tr></thead><tbody>${scaleRows}
          <tr><td>—</td><td><b>INC</b></td><td>Incomplete (requirements pending)</td></tr>
          <tr><td>—</td><td><b>DRP</b></td><td>Dropped</td></tr></tbody></table>
      </details>

      <div class="grade-save-note">Saving sends the grades to the server (PATCH /courses/:code/grades). Students are notified automatically by the database trigger.</div>
      <div class="grade-message" id="bulkGradeMessage"></div>
    </div>`;
}

/* --- Update one row (college grade + remarks) from what was typed --- */
function refreshGradeRow(input) {
  const row = input.closest('tr');
  const midBox = row.querySelector('[data-term="midterm"]');
  const finBox = row.querySelector('[data-term="final"]');
  const pm = parseGradeInput(midBox.value);
  const pf = parseGradeInput(finBox.value);
  const gradeCell  = row.querySelector('.result-grade');
  const remarkCell = row.querySelector('.result-remarks');

  midBox.classList.toggle('input-error', pm.type === 'invalid');
  finBox.classList.toggle('input-error', pf.type === 'invalid');

  const bad = pm.type === 'invalid' ? pm : pf.type === 'invalid' ? pf : null;
  if (bad) {
    gradeCell.textContent = '?';
    remarkCell.innerHTML = `<span class="tag bad">Check entry</span><div class="sub">${bad.msg}</div>`;
    return;
  }

  /* the automatic calculator */
  const calc = computeSemesterGrade(pm.type === 'ok' ? pm.value : undefined, pf.type === 'ok' ? pf.value : undefined);
  if (calc.state === 'none') {
    gradeCell.textContent = '—';
    remarkCell.innerHTML = '<span class="tag warn">Not graded</span>';
  } else if (calc.state === 'awaiting') {
    gradeCell.textContent = '—';
    remarkCell.innerHTML = `<span class="tag warn">In progress</span><div class="sub">${calc.note}</div>`;
  } else if (calc.state === 'complete') {
    const avgText = Number(calc.raw.toFixed(3)).toString();                 // 1.875, 2.5 …
    gradeCell.innerHTML = `<b>${formatGrade(calc.value)}</b>` + (calc.raw === calc.value ? '' : `<div class="sub">average ${avgText}</div>`);
    remarkCell.innerHTML = gradeTag(calc.value);
  } else {
    gradeCell.innerHTML = `<b>${calc.value}</b>`;
    remarkCell.innerHTML = gradeTag(calc.value);
  }
}

/* --- Summary line above the table --- */
function updateGradeSummary() {
  const box = document.getElementById('gradeSummary');
  if (!box) return;

  const calcs = [];
  let invalid = 0;
  document.querySelectorAll('#bulkGradeBody tr').forEach(row => {
    const m = row.querySelector('[data-term="midterm"]');
    const f = row.querySelector('[data-term="final"]');
    if (!m || !f) return;
    const pm = parseGradeInput(m.value), pf = parseGradeInput(f.value);
    if (pm.type === 'invalid' || pf.type === 'invalid') { invalid++; return; }
    calcs.push(computeSemesterGrade(pm.type === 'ok' ? pm.value : undefined, pf.type === 'ok' ? pf.value : undefined));
  });

  const count = pred => calcs.filter(pred).length;
  const avg = averageGrade(calcs.map(c => c.value));
  box.innerHTML = `
    <span class="tag good">Passed ${count(c => isPassing(c.value))}</span>
    <span class="tag bad">Failed ${count(c => gradeStatus(c.value) === 'Failed')}</span>
    <span class="tag warn">INC ${count(c => c.state === 'inc')}</span>
    <span class="tag warn">Dropped ${count(c => c.state === 'drp')}</span>
    <span class="tag warn">In progress ${count(c => c.state === 'awaiting')}</span>
    <span class="tag warn">Not graded ${count(c => c.state === 'none')}</span>
    ${invalid ? `<span class="tag bad">Check entry ${invalid}</span>` : ''}
    <span class="grade-avg">Class average (semester grade): <b>${avg === null ? '—' : avg.toFixed(2)}</b></span>
    ${sheetDirty ? '<span class="unsaved">● Unsaved changes</span>' : ''}`;
}

/* --- Draw the table rows for the selected section + subject --- */
function drawBulkGradeSheet() {
  const sectionEl = document.getElementById('bulkSection');
  const subjectEl = document.getElementById('bulkSubject');
  const body      = document.getElementById('bulkGradeBody');
  if (!sectionEl || !subjectEl || !body) return;

  const section = sectionEl.value;
  const subject = subjectEl.value;
  lastSheetChoice = { section, subject };
  sheetDirty = false;
  hideSuggest();

  const sectionName = section === 'BSIT 2A' ? 'Section A' : 'Section B';
  document.getElementById('gradeSheetTitle').textContent = `${sectionName} · ${subject} · ${semesterLabel()}`;

  const roster = editableBulkGrades.filter(s => s.section === section);

  body.innerHTML = roster.map((s, i) => {
    const e = termEntry(s, subject);
    return `
      <tr>
        <td>${i + 1}</td>
        <td>${s.id}</td>
        <td><b>${s.name}</b></td>
        <td class="entry-cell">${renderGradeControl(s.id, s.name, e.midterm, 'midterm')}</td>
        <td class="entry-cell">${renderGradeControl(s.id, s.name, e.final, 'final')}</td>
        <td class="result-grade"></td>
        <td class="result-remarks"></td>
      </tr>`;
  }).join('') || '<tr><td colspan="7">No students are listed in this section.</td></tr>';

  body.querySelectorAll('tr').forEach(row => {
    const first = row.querySelector('.bulk-grade-value');
    if (first) refreshGradeRow(first);
  });
  updateGradeSummary();
}

/* --- Suggestion popup (the "choices" that appear while typing) --- */
const suggestBox = { el: null, input: null, items: [], active: -1 };

function allGradeChoices() {
  return [
    ...GRADE_SCALE.map(s => ({ value: s.grade, label: s.grade.toFixed(2), note: s.range })),
    { value: 'INC', label: 'INC', note: 'Incomplete' },
    { value: 'DRP', label: 'DRP', note: 'Dropped' }
  ];
}

/* What to suggest for the text typed so far */
function gradeSuggestions(text) {
  const t = String(text).trim().toUpperCase().replace(',', '.');
  const all = allGradeChoices();
  if (t === '') return all;
  if (/^\d+(\.\d*)?$/.test(t)) {
    const n = Number(t);
    if (n >= 10 && n <= 100) {                                   // looks like a percentage
      const g = percentToGrade(n);
      return [{ value: g, label: g.toFixed(2), note: `from ${t}%` }];
    }
    if (n > 5) return [];
    return all.filter(o => isNumericGrade(o.value) && o.label.startsWith(t));   // 1 → 1.00–1.75
  }
  return all.filter(o => typeof o.value === 'string' && o.value.startsWith(t));   // I → INC, D → DRP
}

function hideSuggest() {
  if (suggestBox.el) suggestBox.el.style.display = 'none';
  suggestBox.items = [];
  suggestBox.active = -1;
  suggestBox.input = null;
}

function renderSuggest() {
  const { input, items, active } = suggestBox;
  if (!input || !items.length) { hideSuggest(); return; }

  if (!suggestBox.el) {
    suggestBox.el = document.createElement('div');
    suggestBox.el.className = 'grade-suggest';
    suggestBox.el.setAttribute('role', 'listbox');
    suggestBox.el.addEventListener('mousedown', e => {          // keep focus in the typing box
      e.preventDefault();
      const item = e.target.closest('.gs-item');
      if (item && suggestBox.input) chooseSuggestion(suggestBox.input, suggestBox.items[Number(item.dataset.i)]);
    });
    document.body.appendChild(suggestBox.el);
  }

  const box = suggestBox.el;
  box.innerHTML = items.map((o, i) => {
    const cls = o.value === 'INC' || o.value === 'DRP' ? 'warn' : (isPassing(o.value) ? 'good' : 'bad');
    return `<div class="gs-item ${cls}${i === active ? ' active' : ''}" role="option" data-i="${i}"><b>${o.label}</b><small>${o.note}</small></div>`;
  }).join('');

  /* place it under the typing box (or above it if there is no room) */
  const r = input.getBoundingClientRect();
  box.style.display = 'block';
  box.style.minWidth = Math.max(r.width, 190) + 'px';
  box.style.left = r.left + 'px';
  const h = box.offsetHeight;
  box.style.top = (r.bottom + h + 8 > window.innerHeight && r.top > h + 8) ? (r.top - h - 4) + 'px' : (r.bottom + 4) + 'px';

  const act = box.querySelector('.gs-item.active');
  if (act) {                                                    // keep the highlighted row visible
    if (act.offsetTop < box.scrollTop) box.scrollTop = act.offsetTop;
    else if (act.offsetTop + act.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = act.offsetTop + act.offsetHeight - box.clientHeight;
  }
}

/* showAll = true when the box is first clicked (list every grade) */
function showSuggest(input, showAll) {
  suggestBox.input = input;
  suggestBox.items = showAll ? allGradeChoices() : gradeSuggestions(input.value);
  const typed = input.value.trim();
  if (showAll) {
    const cur = parseGradeInput(typed);
    suggestBox.active = cur.type === 'ok' ? suggestBox.items.findIndex(o => o.value === cur.value) : -1;
  } else {
    const cur = parseGradeInput(typed);                         // never replace what was typed with a different grade:
    suggestBox.active = cur.type === 'ok'                       // only highlight a suggestion that equals it
      ? suggestBox.items.findIndex(o => o.value === cur.value) : -1;
    if (suggestBox.items.length === 1 && suggestBox.items[0].label === typed.toUpperCase()) suggestBox.items = [];   // already complete
  }
  renderSuggest();
}

function focusNextGradeBox(input, step = 1) {
  const column = gradeInputs(input.dataset.term);     // move within the same column (midterm or final)
  const next = column[column.indexOf(input) + step];
  if (next) { next.focus(); next.select(); }
}

function chooseSuggestion(input, item) {
  setCell(input, formatGrade(item.value));
  markSheetChanged();
  hideSuggest();
  focusNextGradeBox(input);
}

/* --- Helpers used by the sheet controls --- */
function gradeInputs(term) {
  const selector = term ? `.bulk-grade-value[data-term="${term}"]` : '.bulk-grade-value';
  return [...document.querySelectorAll(selector)];
}

function markSheetChanged() {
  sheetDirty = true;
  updateGradeSummary();
}

function setCell(input, text) {
  const r = parseGradeInput(text);
  // dropdown options use the 2-decimal form (2 → "2.00"), so normalise valid values first
  input.value = (r.type === 'ok' && input.tagName === 'SELECT') ? formatGrade(r.value) : text;
  refreshGradeRow(input);
}

/* Quick fill: give the same grade to the whole class (or only empty rows) */
function handleApplyFill() {
  const value = document.getElementById('fillValue').value;
  const term  = document.getElementById('fillTerm').value;
  const blankOnly = document.getElementById('fillBlankOnly').checked;
  let n = 0;
  gradeInputs(term).forEach(input => {
    if (!blankOnly || input.value.trim() === '') { setCell(input, value); n++; }
  });
  markSheetChanged();
  const termName = term === 'midterm' ? 'Midterm' : 'Final';
  toast(n ? `Filled ${n} ${termName} grade${n === 1 ? '' : 's'} with ${value}. Review, then press Save.` : `No empty ${termName} rows to fill.`);
}

function handleClearSheet() {
  const term = document.getElementById('fillTerm').value;
  gradeInputs(term).forEach(input => setCell(input, ''));
  markSheetChanged();
  toast(`${term === 'midterm' ? 'Midterm' : 'Final'} column cleared. Press Save to keep the change.`);
}

/* Paste several lines (e.g. a column copied from Excel) → fill downward */
function handleGradePaste(e) {
  const input = e.target.closest('.bulk-grade-value');
  if (!input) return;

  const text = (e.clipboardData || window.clipboardData).getData('text');
  const lines = text.split(/\r?\n/);
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  if (lines.length < 2) return;                       // single value: normal paste

  e.preventDefault();
  const column = gradeInputs(input.dataset.term);     // paste goes down the same column
  const start = column.indexOf(input);
  let n = 0;
  lines.forEach((line, i) => {
    const target = column[start + i];
    if (!target) return;
    const cells = line.split('\t');                   // if several columns were copied, use the last one
    setCell(target, cells[cells.length - 1].trim());
    n++;
  });
  markSheetChanged();
  toast(`Pasted ${n} grade${n === 1 ? '' : 's'}. Review, then press Save.`);
}

/* Keyboard: ↑ ↓ + Enter use the suggestions; with no list open they move between students */
function handleGradeKeys(e) {
  const input = e.target.closest('.bulk-grade-value');
  if (!input) return;

  const listOpen = suggestBox.input === input && suggestBox.items.length > 0;

  if (listOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const last = suggestBox.items.length - 1;
    suggestBox.active = e.key === 'ArrowDown' ? Math.min(last, suggestBox.active + 1) : Math.max(0, suggestBox.active - 1);
    renderSuggest();
    return;
  }
  if (listOpen && e.key === 'Escape') { hideSuggest(); return; }

  if (listOpen && suggestBox.active >= 0 && (e.key === 'Enter' || e.key === 'Tab')) {
    const item = suggestBox.items[suggestBox.active];
    if (e.key === 'Enter') { e.preventDefault(); chooseSuggestion(input, item); }
    else { setCell(input, formatGrade(item.value)); markSheetChanged(); hideSuggest(); }   // Tab moves on by itself
    return;
  }

  if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  hideSuggest();
  focusNextGradeBox(input, e.key === 'ArrowUp' ? -1 : 1);
}

/* --- Save / reload handlers --- */
async function handleSaveGrades() {
  const inputs = gradeInputs();
  const bad = inputs.find(i => parseGradeInput(i.value).type === 'invalid');
  if (bad) {
    toast('Fix the entries marked "Check entry" first.');
    bad.focus(); if (bad.select) bad.select();
    return;
  }

  const subject = document.getElementById('bulkSubject').value;
  const course = grades.find(g => g.course === subject);
  const sem = activeSemester;
  if (!course) { toast('Choose a subject first.'); return; }

  /* One entry per student row. A blank box is sent as null, which tells the server to clear that grade. */
  const entries = [];
  document.querySelectorAll('#bulkGradeBody tr').forEach(row => {
    const mid = row.querySelector('[data-term="midterm"]');
    if (!mid) return;
    const pm = parseGradeInput(mid.value);
    const pf = parseGradeInput(row.querySelector('[data-term="final"]').value);
    entries.push({ studentId: mid.dataset.student, midterm: pm.type === 'ok' ? pm.value : null, final: pf.type === 'ok' ? pf.value : null });
  });

  const saveBtn = document.getElementById('saveBulkGrades');
  saveBtn.disabled = true;
  try {
    const result = await StudyTrackAPI.saveGradeSheet(course.code, sem, entries);     // PATCH /courses/:code/grades?semester=
    await loadGrades();                                                                // read back what the database really holds
    drawBulkGradeSheet();
    showGradeMessage(`<div class="tag good">${result.entries} student${result.entries === 1 ? '' : 's'} saved for ${subject} · ${semesterLabel()}.</div>`);
    toast('Grades saved.');
  } catch (err) {
    showGradeMessage(`<div class="tag bad">Not saved: ${escapeHtml(err.message)}</div>`);
    toast(`Grades not saved: ${err.message}`);
  } finally {
    saveBtn.disabled = false;
  }
}

async function handleResetGrades() {
  if (sheetDirty && !confirm('Discard your unsaved edits and reload the saved grades?')) return;
  try {
    await loadGrades();
    drawBulkGradeSheet();
    showGradeMessage('<div class="tag warn">Reloaded the saved grades from the database.</div>');
    toast('Grades reloaded.');
  } catch (err) { toast(err.message); }
}

/* Changing section / subject with unsaved edits asks first */
function handleSheetChoiceChange(e) {
  if (sheetDirty && !confirm('You have unsaved grades. Discard them?')) {
    document.getElementById('bulkSection').value = lastSheetChoice.section;
    document.getElementById('bulkSubject').value = lastSheetChoice.subject;
    return;
  }
  drawBulkGradeSheet();
}

/* --- Semester switch (used on every grade page, and inside the student details window) --- */
document.addEventListener('click', async e => {
  const btn = e.target.closest('.sem-btn');
  if (!btn || btn.dataset.sem === activeSemester) return;

  if (sheetDirty && currentPage === 'managegrades' && !document.getElementById('studentModal') &&
      !confirm('You have unsaved grades. Discard them and switch semester?')) return;

  activeSemester = btn.dataset.sem;
  sheetDirty = false;
  const needsReload = currentPage === 'reports';       // report numbers are computed per semester on the server (all grades are already loaded)

  if (document.getElementById('studentModal')) {        // inside the details window: reopen on the other semester
    const id = modalStudentId;
    await render(currentPage, { refresh: needsReload });   // keep the page behind it in step (render first: it clears old charts)
    openStudentDetails(id);
    return;
  }
  await render(currentPage, { refresh: needsReload });
});

/* --- Wire up the grade sheet after the page is rendered --- */
function setupBulkGradeSheet() {
  if (currentRole === 'Administrator') { setupAdminGradeReview(); return; }
  const section = document.getElementById('bulkSection');
  const subject = document.getElementById('bulkSubject');
  if (!section || !subject) return;   // Administrator view has no sheet

  section.addEventListener('change', handleSheetChoiceChange);
  subject.addEventListener('change', handleSheetChoiceChange);
  document.getElementById('saveBulkGrades').addEventListener('click', handleSaveGrades);
  document.getElementById('resetBulkGrades').addEventListener('click', handleResetGrades);
  document.getElementById('applyFill').addEventListener('click', handleApplyFill);
  document.getElementById('clearSheet').addEventListener('click', handleClearSheet);

  const body = document.getElementById('bulkGradeBody');
  body.addEventListener('input', e => {                 // live conversion while typing
    if (e.target.matches('.bulk-grade-value')) { refreshGradeRow(e.target); markSheetChanged(); showSuggest(e.target, false); }
  });
  body.addEventListener('change', e => {                // tidy the cell when leaving it (88 → 1.75)
    if (!e.target.matches('.bulk-grade-value')) return;
    const r = parseGradeInput(e.target.value);
    if (r.type === 'ok') setCell(e.target, formatGrade(r.value));
  });
  body.addEventListener('paste', handleGradePaste);
  body.addEventListener('keydown', handleGradeKeys);
  body.addEventListener('focusin', e => {
    if (!e.target.matches('.bulk-grade-value')) return;
    e.target.select();
    showSuggest(e.target, true);                        // show every grade when the box is first clicked
  });
  body.addEventListener('click', e => {                 // re-open the list if it was closed with Esc
    if (e.target.matches('.bulk-grade-value') && suggestBox.input !== e.target) showSuggest(e.target, true);
  });
  body.addEventListener('focusout', () => hideSuggest());
  window.addEventListener('resize', hideSuggest);
  window.addEventListener('scroll', e => { if (e.target !== suggestBox.el) hideSuggest(); }, true);

  drawBulkGradeSheet();
}


/* 7b. DATA VISUALIZATION (uses the StudyTrackCharts component)
   -------------------------------------------------------------------------- */

/* Student view: own grades (college scale: lower is better) */
function setupStudentCharts() {
  StudyTrackCharts.bar('myGradesBar', {
    labels:   grades.map(g => g.code),
    values:   myGradeRows().map(g => (isNumericGrade(g.grade) ? g.grade : null)),
    passMark: PASSING_GRADE,
    college:  true,
    label:    'Your grade'
  });

  const passed = myGradeRows().filter(g => isPassing(g.grade)).length;
  const failed = myGradeRows().filter(g => gradeStatus(g.grade) === 'Failed').length;
  StudyTrackCharts.doughnut('myGradesPie', {
    labels: ['Passed', 'Failed'],
    values: [passed, failed]
  });
}

/* Teacher / Admin view: class-wide statistics, aggregated by the server (GET /reports/overview) */
function setupReportCharts() {
  const o = reportData.overview;
  if (!o) return;

  const codes = o.courses.map(c => c.courseCode);
  const e = o.summary.entries;
  const other = Math.max(0, e.total - e.passed - e.failed);
  const secName = sec => `${sectionLetter(sec.section)} (${sec.section})`;

  StudyTrackCharts.bar('reportSubjectBar', {
    labels:   codes,
    values:   o.courses.map(c => c.classAverage),
    passMark: PASSING_GRADE,
    college:  true,
    label:    'Class average'
  });

  StudyTrackCharts.doughnut('reportPassPie', {
    labels: ['Passed', 'Failed', 'INC / Dropped / In progress / Not graded'],
    values: [e.passed, e.failed, other],
    colors: ['#168568', '#c2414b', '#cfc6e0']
  });

  StudyTrackCharts.groupedBar('reportSectionBar', {
    labels:  codes,
    college: true,
    series:  o.bySection.map((sec, i) => ({ name: secName(sec), color: SECTION_COLORS[i % SECTION_COLORS.length], values: sec.courses.map(c => c.average) }))
  });

  StudyTrackCharts.stackedBar('reportSectionStack', {
    labels: o.bySection.map(sec => sectionLetter(sec.section)),
    series: [
      { name: 'Passed',                 color: '#168568', values: o.bySection.map(sec => sec.entries.passed) },
      { name: 'Failed',                 color: '#c2414b', values: o.bySection.map(sec => sec.entries.failed) },
      { name: 'Open / INC / Dropped',   color: '#cfc6e0', values: o.bySection.map(sec => sec.entries.total - sec.entries.passed - sec.entries.failed) }
    ]
  });

  StudyTrackCharts.groupedBar('reportMidFinal', {
    labels:  codes,
    college: true,
    series:  [
      { name: 'Midterm average', color: '#7650d8', values: o.courses.map(c => c.midtermAverage) },
      { name: 'Final average',   color: '#edaa45', values: o.courses.map(c => c.finalAverage) }
    ]
  });

  StudyTrackCharts.groupedBar('reportDistribution', {
    labels: o.distribution.labels,
    counts: true,
    series: o.bySection.map((sec, i) => ({
      name: secName(sec), color: SECTION_COLORS[i % SECTION_COLORS.length], values: o.distribution.bySection[sec.section] || []
    }))
  });

  /* one set of charts per section */
  o.bySection.forEach((sec, i) => {
    const t = sec.entries;
    StudyTrackCharts.bar(`secBar-${i}`, {
      labels:   codes,
      values:   sec.courses.map(c => c.average),
      passMark: PASSING_GRADE,
      college:  true,
      label:    `${sectionLetter(sec.section)} average`
    });
    StudyTrackCharts.doughnut(`secPie-${i}`, {
      labels: ['Passed', 'Failed', 'Open / INC / Dropped'],
      values: [t.passed, t.failed, Math.max(0, t.total - t.passed - t.failed)],
      colors: ['#168568', '#c2414b', '#cfc6e0']
    });
  });
}


/* 8. ROUTER
   -------------------------------------------------------------------------- */
const pages = {
  dashboard:     dashboardPage,
  grades:        gradesPage,
  schedule:      schedulePage,
  assignments:   assignmentsPage,
  announcements: announcementsPage,
  notifications: notificationsPage,
  students:      studentsPage,
  managegrades:  manageGradesPage,
  reports:       reportsPage
};

/* Page-specific setup that must run after the HTML is inserted */
const pageSetup = {
  assignments:  () => bindAssignmentView(),
  students:     () => (currentRole === 'Administrator' ? bindSectionSearch('studentSearch') : bindTableSearch('studentSearch', 'studentBody')),
  grades:       setupStudentCharts,
  reports:      setupReportCharts,
  managegrades: setupBulkGradeSheet
};

/* Data each page needs. They run (as GET requests) every time the page is opened,
   so what you see is always what is stored in the database – even if someone else changed it. */
const pageLoaders = {
  dashboard:     () => Promise.all([loadAssignments(), loadAnnouncements(), loadNotifications(), loadStudents().then(loadGrades)]),
  grades:        () => loadGrades(),
  schedule:      () => loadSchedule(),
  assignments:   () => Promise.all([loadAssignments(), loadStudents()]),
  announcements: () => loadAnnouncements(),
  notifications: () => loadNotifications(),
  students:      () => Promise.all([loadStudents(), loadAssignments()]),
  managegrades:  () => loadStudents().then(loadGrades),
  reports:       async () => {
    try { await loadStudents(); await loadGrades(); } catch (e) { /* the report request below does not need them */ }
    await loadReports();
  }
};

let renderSeq = 0;      // guards against a slow response arriving after the user already moved on

async function render(page = currentPage, { refresh = true } = {}) {
  const seq = ++renderSeq;
  currentPage = page;

  document.querySelectorAll('.nav').forEach(n => n.classList.toggle('active', n.dataset.page === page));
  document.getElementById('crumb').textContent =
    (page === 'managegrades' && currentRole === 'Administrator') ? 'Grade Records' : (PAGE_LABELS[page] || PAGE_LABELS.dashboard);
  document.getElementById('sidebar').classList.remove('open');

  if (refresh && pageLoaders[page]) {
    try {
      await pageLoaders[page]();
    } catch (err) {
      if (seq === renderSeq) toast(`Could not load data: ${err.message}`);     // fall through and draw what we already have
    }
    if (seq !== renderSeq) return;                                              // a newer render() took over
  }

  StudyTrackCharts.destroyAll();     // free old chart objects before the page changes
  content.innerHTML = (pages[page] || dashboardPage)();

  if (pageSetup[page]) pageSetup[page]();
}


/* 9. ROLE-BASED ACCESS
   -------------------------------------------------------------------------- */

/* Show or hide sidebar items based on the logged-in role */
function applyRoleAccess() {
  document.querySelectorAll('[data-roles]').forEach(item => {
    const allowedRoles = item.dataset.roles.split(',');
    item.style.display = allowedRoles.includes(currentRole) ? 'flex' : 'none';
  });

  /* Administrators review grades; teachers manage them */
  const gradesNav = document.querySelector('.nav[data-page="managegrades"]');
  if (gradesNav) gradesNav.lastChild.textContent = currentRole === 'Administrator' ? 'Grade Records' : 'Manage Grades';

  document.getElementById('currentAccount').textContent = `${currentRole} account`;
  document.getElementById('avatar').textContent = AVATAR_INITIALS[currentRole];
  if (currentUser) document.getElementById('avatar').title = `${currentUser.fullName} (${currentUser.username})`;
}


/* GENERIC FORM WINDOW  (Add student · Post assignment · Post announcement)
   -------------------------------------------------------------------------- */
function closeFormModal() {
  const el = document.getElementById('formModal');
  if (el) el.remove();
  document.removeEventListener('keydown', handleFormModalKeys);
}

function handleFormModalKeys(e) {
  if (e.key === 'Escape') closeFormModal();
}

/* fields: [{ name, label, type: text|textarea|select|date, options:[{value,label}], value, required, maxlength, placeholder }]
   onSubmit(values) must return a promise; if it throws, the message is shown inside the window. */
function openFormModal({ title, intro = '', fields, submitLabel = 'Save', onSubmit }) {
  closeFormModal();

  const controls = fields.map(f => {
    const common = `name="${f.name}" id="ff_${f.name}"${f.required ? ' required' : ''}${f.maxlength ? ` maxlength="${f.maxlength}"` : ''}`;
    let control;
    if (f.type === 'select') {
      control = `<select ${common}>${f.options.map(o =>
        `<option value="${escapeHtml(o.value)}"${o.value === f.value ? ' selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}</select>`;
    } else if (f.type === 'textarea') {
      control = `<textarea ${common} rows="4" placeholder="${escapeHtml(f.placeholder || '')}"></textarea>`;
    } else {
      control = `<input ${common} type="${f.type || 'text'}" value="${escapeHtml(f.value || '')}" placeholder="${escapeHtml(f.placeholder || '')}">`;
    }
    return `<label class="form-field">${escapeHtml(f.label)}${control}</label>`;
  }).join('');

  const overlay = document.createElement('div');
  overlay.id = 'formModal';
  overlay.className = 'modal-backdrop';
  overlay.innerHTML = `
    <div class="modal form-modal" role="dialog" aria-modal="true" aria-labelledby="formModalTitle">
      <button class="modal-close secondary" type="button" aria-label="Close" id="formClose">✕</button>
      <h2 id="formModalTitle">${escapeHtml(title)}</h2>
      <div class="sub">${escapeHtml(intro)}</div>
      <form id="formModalForm">
        ${controls}
        <div class="form-error" id="formError" role="alert"></div>
        <div class="modal-actions">
          <button class="secondary" type="button" id="formCancel">Cancel</button>
          <button class="primary" type="submit" id="formSubmit">${escapeHtml(submitLabel)}</button>
        </div>
      </form>
    </div>`;
  document.body.appendChild(overlay);

  overlay.addEventListener('mousedown', e => { if (e.target === overlay) closeFormModal(); });
  document.getElementById('formClose').addEventListener('click', closeFormModal);
  document.getElementById('formCancel').addEventListener('click', closeFormModal);
  document.addEventListener('keydown', handleFormModalKeys);

  document.getElementById('formModalForm').addEventListener('submit', async e => {
    e.preventDefault();
    const values = {};
    new FormData(e.target).forEach((v, k) => { const t = String(v).trim(); if (t !== '') values[k] = t; });   // empty optional fields are not sent

    const submit = document.getElementById('formSubmit');
    const errorBox = document.getElementById('formError');
    errorBox.textContent = '';
    submit.disabled = true;
    try {
      await onSubmit(values);
      closeFormModal();
    } catch (err) {
      errorBox.textContent = err.message;
      submit.disabled = false;
    }
  });

  const first = overlay.querySelector('input, select, textarea');
  if (first) first.focus();
}

/* POST /students */
async function openAddStudent() {
  let sections;
  try { sections = await StudyTrackAPI.sections(); } catch (err) { toast(err.message); return; }

  openFormModal({
    title: 'Add student',
    intro: 'The student is enrolled in every subject for the 1st semester.',
    submitLabel: 'Add student',
    fields: [
      { name: 'fullName', label: 'Full name', type: 'text', required: true, maxlength: 100 },
      { name: 'section', label: 'Section', type: 'select', options: sections.map(s => ({ value: s.name, label: s.name })) },
      { name: 'status', label: 'Account status', type: 'select', value: 'Pending',
        options: ['Active', 'Pending', 'Inactive'].map(v => ({ value: v, label: v })) }
    ],
    onSubmit: async values => {
      const created = await StudyTrackAPI.createStudent(values);
      toast(`${created.name} added as ${created.id}.`);
      await render('students');
    }
  });
}

/* POST /assignments */
function openPostAssignment() {
  openFormModal({
    title: 'Post assignment',
    intro: 'Students enrolled in the subject get a notification automatically.',
    submitLabel: 'Post assignment',
    fields: [
      { name: 'courseCode', label: 'Subject', type: 'select', options: grades.map(g => ({ value: g.code, label: `${g.code} — ${g.course}` })) },
      { name: 'title', label: 'Title', type: 'text', required: true, maxlength: 150 },
      { name: 'description', label: 'Description (optional)', type: 'textarea', maxlength: 2000 },
      { name: 'dueDate', label: 'Due date', type: 'date', required: true }
    ],
    onSubmit: async values => {
      await StudyTrackAPI.createAssignment(values);
      toast('Assignment posted.');
      await render('assignments');
    }
  });
}

/* POST /announcements */
function openPostAnnouncement() {
  openFormModal({
    title: 'Post announcement',
    intro: 'Every student receives a notification.',
    submitLabel: 'Post announcement',
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true, maxlength: 150 },
      { name: 'body', label: 'Message', type: 'textarea', required: true, maxlength: 2000 },
      { name: 'postedByLabel', label: 'Posted by (optional)', type: 'text', maxlength: 60, placeholder: currentRole === 'Administrator' ? 'Academic Office' : 'Faculty Notice' }
    ],
    onSubmit: async values => {
      await StudyTrackAPI.createAnnouncement(values);
      toast('Announcement posted.');
      await render('announcements');
    }
  });
}


/* 10. EVENT LISTENERS
   -------------------------------------------------------------------------- */

/* --- Navigation: sidebar buttons (data-page) and "View all" links (data-go) --- */
document.addEventListener('click', e => {
  const nav = e.target.closest('[data-page]');
  if (nav) {
    const allowedRoles = nav.dataset.roles;
    if (allowedRoles && !allowedRoles.split(',').includes(currentRole)) {
      toast('Switch to Teacher or Administrator to access this section.');
      return;
    }
    render(nav.dataset.page);
    return;
  }

  const go = e.target.closest('[data-go]');
  if (go) { render(go.dataset.go); return; }

});

/* --- Topbar: notification bell and mobile menu --- */
document.getElementById('bell').addEventListener('click', () => render('notifications'));
document.getElementById('menuBtn').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
});

/* --- Login: show/hide password --- */
document.getElementById('togglePassword').addEventListener('click', () => {
  const field = document.getElementById('loginPassword');
  const button = document.getElementById('togglePassword');
  const showing = field.type === 'password';

  field.type = showing ? 'text' : 'password';
  button.textContent = showing ? 'Hide' : 'Show';
  button.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
});

/* --- Session: start (after login or when a saved token is still valid) and end --- */
async function startSession(user) {
  currentUser = user;
  currentRole = user.role;
  activeSemester = SEMESTERS[0].key;               // every login starts on the 1st semester
  sheetDirty = false;

  await loadAllData();                             // GET /meta, /courses, /schedule, /announcements, /assignments, /students, /grades, ...

  document.getElementById('loginError').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('appShell').style.display = 'flex';

  applyRoleAccess();
  await render('dashboard', { refresh: false });   // the data was just loaded
  checkDueReminders();
}

function endSession(message) {
  StudyTrackAPI.logout();                          // the server keeps no session: forgetting the token is the logout
  renderSeq++;                                     // cancel any page that is still loading
  closeStudentDetails();
  closeFormModal();
  StudyTrackCharts.destroyAll();

  currentUser = null;
  grades = []; tasks = []; schedule = []; announcements = []; students = []; notifications = [];
  editableBulkGrades = []; editableSubmissions = {};
  reportData = { overview: null, error: null };
  STUDENT_ACCOUNT_ID = null;

  document.getElementById('appShell').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'grid';
  document.getElementById('loginPassword').value = '';
  document.getElementById('loginUsername').value = '';
  currentPage = 'dashboard';
  if (message) toast(message);
}

/* A 401 from any request (expired or invalid token) sends the user back to the login screen */
StudyTrackAPI.onUnauthorized(() => endSession('Your session has expired. Please log in again.'));

/* --- Login: submit  →  POST /auth/login --- */
document.getElementById('loginForm').addEventListener('submit', async e => {
  e.preventDefault();

  const role = document.getElementById('loginRole').value;
  const username = document.getElementById('loginUsername').value.trim().toLowerCase();
  const password = document.getElementById('loginPassword').value;
  const errorBox = document.getElementById('loginError');
  const submit = e.target.querySelector('button[type="submit"]');

  submit.disabled = true;
  submit.textContent = 'Signing in…';
  try {
    const { user } = await StudyTrackAPI.login(username, password, role);
    await startSession(user);
  } catch (err) {
    StudyTrackAPI.logout();
    errorBox.textContent = err.status === 401
      ? 'The username, password, or account type is incorrect.'
      : (err.message || 'Could not sign in.');
    errorBox.style.display = 'block';
  } finally {
    submit.disabled = false;
    submit.textContent = 'Log in';
  }
});

/* --- Logout --- */
document.getElementById('logoutBtn').addEventListener('click', () => endSession());

/* --- Keep the user signed in after a page refresh while the token is still valid  →  GET /auth/me --- */
(async function restoreSession() {
  if (!StudyTrackAPI.hasToken()) return;
  try {
    const { user } = await StudyTrackAPI.me();
    await startSession(user);
  } catch (err) {
    StudyTrackAPI.logout();
  }
})();
