/* Central configuration – every setting comes from environment variables (.env) with safe defaults. */
require('dotenv').config();

const schoolYear = process.env.SCHOOL_YEAR || '2026-2027';

module.exports = {
  port: Number(process.env.PORT) || 3000,

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'studytrack'
  },

  jwt: {
    secret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN || '2h'
  },

  schoolYear,
  /* `term` must match enrollments.school_term in the database exactly */
  semesters: [
    { key: '1st', label: '1st Semester', term: `1st Sem ${schoolYear}` },
    { key: '2nd', label: '2nd Semester', term: `2nd Sem ${schoolYear}` }
  ],

  demoDate: process.env.DEMO_DATE || null,
  dueSoonDays: Number(process.env.DUE_SOON_DAYS) || 4,
  enforceCourseOwnership: process.env.ENFORCE_COURSE_OWNERSHIP === 'true',
  corsOrigin: process.env.CORS_ORIGIN || '*'
};
