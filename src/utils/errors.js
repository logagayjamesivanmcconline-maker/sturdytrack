/* Consistent error handling.
   Every error leaves the API in the same JSON shape:
     { "error": { "status": 404, "code": "NOT_FOUND", "message": "...", "details": [ ... ] } } */

class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest    = (msg, details) => new ApiError(400, 'BAD_REQUEST', msg, details);
const unauthorized  = (msg = 'Authentication required.') => new ApiError(401, 'UNAUTHORIZED', msg);
const forbidden     = (msg = 'You do not have permission to do this.') => new ApiError(403, 'FORBIDDEN', msg);
const notFound      = (msg = 'Resource not found.') => new ApiError(404, 'NOT_FOUND', msg);
const conflict      = (msg, details) => new ApiError(409, 'CONFLICT', msg, details);
const unprocessable = (msg, details) => new ApiError(422, 'VALIDATION_FAILED', msg, details);

/* Express 4 does not catch rejected promises by itself – this wrapper forwards them to the error handler */
const asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function notFoundHandler(req, res, next) {
  next(notFound(`No route for ${req.method} ${req.originalUrl}`));
}

/* eslint-disable-next-line no-unused-vars */
function errorHandler(err, req, res, next) {
  let e = err;

  if (!(e instanceof ApiError)) {
    if (err.type === 'entity.parse.failed')            e = badRequest('The request body is not valid JSON.');
    else if (err.type === 'entity.too.large')          e = new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.');
    else if (err.code === 'ER_DUP_ENTRY')              e = conflict('This record already exists.');
    else if (err.code === 'ER_NO_REFERENCED_ROW_2')    e = unprocessable('A referenced record does not exist.');
    else if (err.code === 'ER_ROW_IS_REFERENCED_2')    e = conflict('This record is still used by other records and cannot be removed.');
    else if (err.sqlState === '45000')                 e = unprocessable(err.sqlMessage || 'Rejected by a database rule.');   // SIGNAL in sp_save_grade
    else if (err.code === 'ECONNREFUSED' || err.code === 'PROTOCOL_CONNECTION_LOST')
      e = new ApiError(503, 'DATABASE_UNAVAILABLE', 'The database is not reachable. Is MySQL running?');
  }

  if (!(e instanceof ApiError)) {
    console.error('[unhandled error]', err);
    e = new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong on the server.');
  }

  const body = { error: { status: e.status, code: e.code, message: e.message } };
  if (e.details) body.error.details = e.details;
  res.status(e.status).json(body);
}

module.exports = {
  ApiError, badRequest, unauthorized, forbidden, notFound, conflict, unprocessable,
  asyncHandler, notFoundHandler, errorHandler
};
