/* Tiny input validators (no extra dependency). Each throws a 422 with a helpful message. */
const { unprocessable } = require('./errors');

function str(body, field, { min = 1, max = 255, optional = false } = {}) {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') {
    if (optional) return undefined;
    throw unprocessable(`"${field}" is required.`, [{ field, message: 'required' }]);
  }
  if (typeof raw !== 'string') throw unprocessable(`"${field}" must be text.`, [{ field, message: 'must be a string' }]);
  const value = raw.trim();
  if (value.length < min || value.length > max) {
    throw unprocessable(`"${field}" must be ${min}–${max} characters long.`, [{ field, message: `length ${min}-${max}` }]);
  }
  return value;
}

function oneOf(body, field, allowed, { optional = false } = {}) {
  const value = body[field];
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    throw unprocessable(`"${field}" is required.`, [{ field, message: 'required' }]);
  }
  if (!allowed.includes(value)) {
    throw unprocessable(`"${field}" must be one of: ${allowed.join(', ')}.`, [{ field, message: `allowed: ${allowed.join(', ')}` }]);
  }
  return value;
}

function isoDate(body, field, { optional = false } = {}) {
  const value = body[field];
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    throw unprocessable(`"${field}" is required.`, [{ field, message: 'required' }]);
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
    throw unprocessable(`"${field}" must be a real date written as YYYY-MM-DD.`, [{ field, message: 'YYYY-MM-DD' }]);
  }
  return value;
}

/* Request bodies must be JSON objects */
function bodyObject(req) {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) {
    throw unprocessable('The request body must be a JSON object.');
  }
  return b;
}

module.exports = { str, oneOf, isoDate, bodyObject };
