/* Authentication
     POST /api/v1/auth/login   – exchange username + password + role for a JWT
     GET  /api/v1/auth/me      – the logged-in user's profile (used to restore a session) */
const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');

const config = require('../config');
const { query } = require('../db');
const { authenticate } = require('../middleware/auth');
const { asyncHandler, unauthorized, unprocessable } = require('../utils/errors');
const { str, oneOf, bodyObject } = require('../utils/validate');

const router = express.Router();

/* Slow down password guessing */
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { status: 429, code: 'TOO_MANY_REQUESTS', message: 'Too many login attempts. Try again in a few minutes.' } }
});

const PROFILE_SQL = `
  SELECT u.user_id, u.username, u.password_hash, u.role, u.is_active,
         s.student_id, s.full_name AS student_name, s.status AS student_status, sec.section_name,
         t.teacher_id, t.full_name AS teacher_name, t.department
  FROM users u
  LEFT JOIN students s   ON s.user_id = u.user_id
  LEFT JOIN sections sec ON sec.section_id = s.section_id
  LEFT JOIN teachers t   ON t.user_id = u.user_id`;

function toUser(row) {
  return {
    id: row.user_id,
    username: row.username,
    role: row.role,
    fullName: row.student_name || row.teacher_name || 'Administrator',
    studentId: row.student_id || null,
    teacherId: row.teacher_id || null,
    section: row.section_name || null,
    department: row.department || null
  };
}

/* The demo database stores SHA-256 hex digests (see users.password_hash). Production systems should use bcrypt/argon2. */
function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function sameHash(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

router.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  const username = str(body, 'username', { max: 50 });
  const password = body.password;                       // not trimmed: spaces may be part of a password
  if (typeof password !== 'string' || !password || password.length > 200) {
    throw unprocessable('"password" is required.', [{ field: 'password', message: 'required' }]);
  }
  const role = oneOf(body, 'role', ['Student', 'Teacher', 'Administrator']);

  const [row] = await query(`${PROFILE_SQL} WHERE u.username = ? LIMIT 1`, [username]);

  /* One generic message for every failure, so attackers cannot tell which part was wrong */
  const fail = () => unauthorized('The username, password, or account type is incorrect.');
  if (!row || !row.is_active || row.role !== role || !sameHash(row.password_hash, sha256(password))) throw fail();

  const user = toUser(row);
  const token = jwt.sign(
    { username: user.username, role: user.role, studentId: user.studentId, teacherId: user.teacherId },
    config.jwt.secret,
    { subject: String(user.id), expiresIn: config.jwt.expiresIn }
  );

  res.json({ token, tokenType: 'Bearer', expiresIn: config.jwt.expiresIn, user });
}));

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  const [row] = await query(`${PROFILE_SQL} WHERE u.user_id = ? LIMIT 1`, [req.user.id]);
  if (!row || !row.is_active) throw unauthorized('This account is no longer active.');
  res.json({ user: toUser(row) });
}));

module.exports = router;
