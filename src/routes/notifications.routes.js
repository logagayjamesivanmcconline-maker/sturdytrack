/* Notifications – always the logged-in user's own
     GET    /api/v1/notifications           newest first (?unread=true)
     PATCH  /api/v1/notifications           { "isRead": true }  → mark ALL as read
     PATCH  /api/v1/notifications/:id       { "isRead": true|false }
     DELETE /api/v1/notifications/:id */
const express = require('express');
const { query } = require('../db');
const { authenticate } = require('../middleware/auth');
const { asyncHandler, notFound, unprocessable } = require('../utils/errors');
const { bodyObject } = require('../utils/validate');

const router = express.Router();
router.use(authenticate);

const toNotification = r => ({
  id: r.notification_id, type: r.type, title: r.title, message: r.message,
  isRead: !!r.is_read, createdAt: r.created_at
});

function readFlag(req) {
  const { isRead } = bodyObject(req);
  if (typeof isRead !== 'boolean') throw unprocessable('"isRead" must be true or false.', [{ field: 'isRead', message: 'boolean required' }]);
  return isRead;
}

router.get('/', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT notification_id, type, title, message, is_read, created_at FROM notifications
     WHERE user_id = ? ${req.query.unread === 'true' ? 'AND is_read = FALSE' : ''}
     ORDER BY created_at DESC, notification_id DESC`, [req.user.id]);
  res.json(rows.map(toNotification));
}));

router.patch('/', asyncHandler(async (req, res) => {
  const isRead = readFlag(req);
  const result = await query('UPDATE notifications SET is_read = ? WHERE user_id = ?', [isRead, req.user.id]);
  res.json({ updated: result.affectedRows });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const isRead = readFlag(req);
  const result = await query('UPDATE notifications SET is_read = ? WHERE notification_id = ? AND user_id = ?', [isRead, req.params.id, req.user.id]);
  if (!result.affectedRows) {
    const [row] = await query('SELECT notification_id FROM notifications WHERE notification_id = ? AND user_id = ?', [req.params.id, req.user.id]);
    if (!row) throw notFound('Notification not found.');        // (affectedRows is also 0 when the value did not change)
  }
  const [row] = await query('SELECT notification_id, type, title, message, is_read, created_at FROM notifications WHERE notification_id = ?', [req.params.id]);
  res.json(toNotification(row));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const result = await query('DELETE FROM notifications WHERE notification_id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!result.affectedRows) throw notFound('Notification not found.');
  res.status(204).end();
}));

module.exports = router;
