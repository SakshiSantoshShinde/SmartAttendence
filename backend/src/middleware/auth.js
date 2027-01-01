const db = require('../config/db');
const { verifyAccessToken } = require('../utils/tokens');
const { AppError } = require('../utils/errors');

async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'Authentication token required');
    }

    const token = authHeader.slice(7).trim();
    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (_err) {
      throw new AppError(401, 'Invalid or expired authentication token');
    }

    if (payload.type !== 'access') {
      throw new AppError(401, 'Invalid token type');
    }

    const userRes = await db.query(
      `SELECT u.id, u.employee_id, u.name, u.email, u.department_id, u.status, u.token_version
       FROM users u
       WHERE u.id = $1`,
      [payload.sub]
    );

    if (userRes.rowCount === 0) {
      throw new AppError(401, 'User account not found');
    }

    const user = userRes.rows[0];
    if (user.status !== 'active') {
      throw new AppError(403, 'Account is disabled or not yet activated');
    }

    if (user.token_version !== payload.tokenVersion) {
      throw new AppError(401, 'Session has been revoked; please sign in again');
    }

    const rolesRes = await db.query(
      'SELECT role FROM user_roles WHERE user_id = $1',
      [user.id]
    );

    const coordRes = await db.query(
      'SELECT id FROM divisions WHERE coordinator_id = $1 AND is_active = TRUE',
      [user.id]
    );

    req.user = {
      id: user.id,
      employeeId: user.employee_id,
      name: user.name,
      email: user.email,
      departmentId: user.department_id,
      status: user.status,
      roles: rolesRes.rows.map((r) => r.role),
      coordinatedDivisionIds: coordRes.rows.map((d) => d.id),
    };

    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { authenticate };
