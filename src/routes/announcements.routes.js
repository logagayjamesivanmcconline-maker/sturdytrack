/* Announcements
     GET    /api/v1/announcements        newest first
     POST   /api/v1/announcements        post (Teacher / Administrator) – every other active account (students, teachers, administrators) gets a notification
     DELETE /api/v1/announcements/:id    remove (Administrator) */
const express = require('express');
const { query, withTransaction } = require('../db');
const { authenticate, requireRole, STAFF } = require('../middleware/auth');
const { asyncHandler, notFound } = require('../utils/errors');
const { str, bodyObject } = require('../utils/validate');

const router = express.Router();

const toAnnouncement = r => ({ id: r.announcement_id, title: r.title, body: r.body, by: r.posted_by_label, postedAt: r.posted_at });

router.get('/', authenticate, asyncHandler(async (req, res) => {
  const rows = await query('SELECT announcement_id, title, body, posted_by_label, posted_at FROM announcements ORDER BY posted_at DESC, announcement_id DESC');
  res.json(rows.map(toAnnouncement));
}));

router.post('/', authenticate, requireRole(...STAFF), asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  const title = str(body, 'title', { min: 3, max: 150 });
  const text = str(body, 'body', { min: 3, max: 2000 });
  const label = str(body, 'postedByLabel', { max: 60, optional: true }) ||
                (req.user.role === 'Administrator' ? 'Academic Office' : 'Faculty Notice');

  const id = await withTransaction(async conn => {
    const [ins] = await conn.query(
      'INSERT INTO announcements (title, body, posted_by_label, posted_by_user) VALUES (?, ?, ?, ?)',
      [title, text, label, req.user.id]);
    /* everyone with an active account is told - students, teachers and administrators - except the person who posted it */
    await conn.query(
      `INSERT INTO notifications (user_id, type, title, message)
       SELECT user_id, 'Announcement', 'New school announcement', ? FROM users WHERE is_active = TRUE AND user_id <> ?`,
      [title.slice(0, 500), req.user.id]);
    return ins.insertId;
  });

  const [row] = await query('SELECT announcement_id, title, body, posted_by_label, posted_at FROM announcements WHERE announcement_id = ?', [id]);
  res.status(201).location(`/api/v1/announcements/${id}`).json(toAnnouncement(row));
}));

router.delete('/:id', authenticate, requireRole('Administrator'), asyncHandler(async (req, res) => {
  const result = await query('DELETE FROM announcements WHERE announcement_id = ?', [req.params.id]);
  if (!result.affectedRows) throw notFound(`Announcement ${req.params.id} was not found.`);
  res.status(204).end();
}));

module.exports = router;
