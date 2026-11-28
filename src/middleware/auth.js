/* Stateless authentication with JSON Web Tokens (JWT).
   The client sends:   Authorization: Bearer <token>
   The server keeps no session – everything it needs (user id, role, student/teacher id) is inside the signed token. */
const jwt = require('jsonwebtoken');
const config = require('../config');
const { unauthorized, forbidden } = require('../utils/errors');

function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(unauthorized('Missing or malformed Authorization header. Use "Authorization: Bearer <token>".'));
  }

  let payload;
  try {
    payload = jwt.verify(token, config.jwt.secret);
  } catch (err) {
    return next(unauthorized(err.name === 'TokenExpiredError' ? 'Your session has expired. Please log in again.' : 'Invalid token.'));
  }

  req.user = {
    id: Number(payload.sub),
    username: payload.username,
    role: payload.role,
    studentId: payload.studentId || null,
    teacherId: payload.teacherId || null
  };
  next();
}

/* Role-based access control:  router.post('/x', authenticate, requireRole('Teacher'), handler) */
const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role)
    ? next()
    : next(forbidden(`This action is only available to: ${roles.join(', ')}.`));

const STAFF = ['Teacher', 'Administrator'];

module.exports = { authenticate, requireRole, STAFF };
