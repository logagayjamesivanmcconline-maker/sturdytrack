/* Express application: middleware, routes, static front end, error handling. */
const express = require('express');
const cors = require('cors');
const path = require('path');

const config = require('./config');
const { notFoundHandler, errorHandler } = require('./utils/errors');

const app = express();
app.disable('x-powered-by');

app.use(cors({ origin: config.corsOrigin }));
app.use(express.json({ limit: '8mb' }));

/* One-line request log:  GET /api/v1/grades 200 12ms */
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`));
  next();
});

/* ---------------- REST API (versioned under /api/v1) ---------------- */
const api = express.Router();

api.get('/', (req, res) => {                      // a small "table of contents" of the API
  const base = '/api/v1';
  res.json({
    name: 'StudyTrack REST API', version: '1.0',
    resources: {
      auth: `${base}/auth/login`, meta: `${base}/meta`, courses: `${base}/courses`, sections: `${base}/sections`,
      schedule: `${base}/schedule`, students: `${base}/students`, grades: `${base}/grades`,
      assignments: `${base}/assignments`, submissions: `${base}/submissions`,
      announcements: `${base}/announcements`, notifications: `${base}/notifications`, reports: `${base}/reports/summary`
    },
    documentation: 'See docs/API_DOCUMENTATION.md'
  });
});
api.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

api.use('/auth', require('./routes/auth.routes'));
api.use('/', require('./routes/reference.routes'));
api.use('/students', require('./routes/students.routes'));
api.use('/', require('./routes/grades.routes'));
api.use('/', require('./routes/assignments.routes'));
api.use('/announcements', require('./routes/announcements.routes'));
api.use('/notifications', require('./routes/notifications.routes'));
api.use('/reports', require('./routes/reports.routes'));

app.use('/api/v1', api);
app.use('/api', notFoundHandler);                 // unknown API paths → JSON 404 (not an HTML page)

/* ---------------- Front end (static files) ---------------- */
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use(errorHandler);

module.exports = app;
