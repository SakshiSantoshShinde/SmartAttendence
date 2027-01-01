const { ZodError } = require('zod');
const { AppError } = require('../utils/errors');

function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation error',
      details: err.errors.map((e) => ({
        path: e.path.join('.'),
        message: e.message,
      })),
    });
  }

  if (err && err.code === '23505') {
    return res.status(409).json({
      error: 'Duplicate record conflict',
      details: err.detail || err.message,
    });
  }

  if (err && err.code === '23503') {
    return res.status(400).json({
      error: 'Invalid reference',
      details: err.detail || err.message,
    });
  }

  console.error('Unhandled error:', err);
  return res.status(500).json({
    error: 'Internal server error',
  });
}

module.exports = { errorHandler };
