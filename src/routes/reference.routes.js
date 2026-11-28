/* Read-only reference data
     GET /api/v1/meta       – school year, semesters, passing grade, "today" (public)
     GET /api/v1/courses    – subjects with their teacher
     GET /api/v1/sections   – class sections
     GET /api/v1/schedule   – weekly class meetings */
const express = require('express');
const config = require('../config');
const { query } = require('../db');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../utils/errors');
const { today } = require('../utils/dates');

const router = express.Router();

router.get('/meta', asyncHandler(async (req, res) => {
  const [setting] = await query("SELECT setting_value FROM system_settings WHERE setting_key = 'passing_grade'");
  res.json({
    schoolYear: config.schoolYear,
    today: today(),
    passingGrade: setting ? Number(setting.setting_value) : 3.0,
    semesters: config.semesters.map(({ key, label, term }) => ({ key, label, term }))
  });
}));

router.get('/courses', authenticate, asyncHandler(async (req, res) => {
  /* Ordered by teacher_id so the list keeps the same subject order the UI has always shown */
  const rows = await query(`
    SELECT c.course_code, c.course_name, c.units, c.teacher_id, t.full_name AS teacher_name
    FROM courses c JOIN teachers t ON t.teacher_id = c.teacher_id
    ORDER BY c.teacher_id, c.course_code`);
  res.json(rows.map(r => ({
    code: r.course_code, name: r.course_name, units: r.units,
    teacherId: r.teacher_id, teacherName: r.teacher_name
  })));
}));

router.get('/sections', authenticate, asyncHandler(async (req, res) => {
  const rows = await query('SELECT section_id, section_name, program, year_level FROM sections ORDER BY section_name');
  res.json(rows.map(r => ({ id: r.section_id, name: r.section_name, program: r.program, yearLevel: r.year_level })));
}));

router.get('/schedule', authenticate, asyncHandler(async (req, res) => {
  const rows = await query(`
    SELECT day_of_week, start_time, end_time, room, course_code, course_name, teacher_name
    FROM v_class_schedule
    ORDER BY FIELD(day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'), start_time`);
  res.json(rows.map(r => ({
    courseCode: r.course_code, courseName: r.course_name, teacherName: r.teacher_name,
    day: r.day_of_week, startTime: String(r.start_time).slice(0, 5), endTime: String(r.end_time).slice(0, 5), room: r.room
  })));
}));

module.exports = router;
