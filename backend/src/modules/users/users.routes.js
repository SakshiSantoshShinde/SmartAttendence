const express = require('express');
const { z } = require('zod');
const db = require('../../config/db');
const { authenticate } = require('../../middleware/auth');
const { requireRoles } = require('../../middleware/rbac');
const { AppError } = require('../../utils/errors');
const { generateRandomToken, hashToken } = require('../../utils/tokens');
const { sendActivationEmail } = require('../auth/mailer');

const router = express.Router();
router.use(authenticate);

const statusSchema = z.object({
  status: z.enum(['active', 'disabled']),
});

router.get('/', requireRoles('super_admin', 'hod'), async (req, res, next) => {
  try {
    const params = [];
    const conditions = [];

    if (!req.user.roles.includes('super_admin')) {
      params.push(req.user.departmentId);
      conditions.push(`u.department_id = $${params.length}`);
    } else if (req.query.departmentId) {
      params.push(Number(req.query.departmentId));
      conditions.push(`u.department_id = $${params.length}`);
    }

    if (req.query.role) {
      params.push(String(req.query.role));
      conditions.push(
        `EXISTS (SELECT 1 FROM user_roles ur2 WHERE ur2.user_id = u.id AND ur2.role = $${params.length})`
      );
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT u.id, u.employee_id, u.name, u.email, u.department_id,
              d.name AS department_name, u.status, u.created_at,
              COALESCE(
                (SELECT json_agg(ur.role ORDER BY ur.role)
                 FROM user_roles ur WHERE ur.user_id = u.id),
                '[]'::json
              ) AS roles
       FROM users u
       LEFT JOIN departments d ON d.id = u.department_id
       ${where}
       ORDER BY u.name`,
      params
    );

    res.json({ users: result.rows });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/status', requireRoles('super_admin', 'hod'), async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    const { status } = statusSchema.parse(req.body);

    if (targetId === req.user.id && status === 'disabled') {
      throw new AppError(400, 'You cannot disable your own account');
    }

    const userRes = await db.query(
      'SELECT id, department_id, status FROM users WHERE id = $1',
      [targetId]
    );
    if (userRes.rowCount === 0) {
      throw new AppError(404, 'User not found');
    }
    const target = userRes.rows[0];

    if (!req.user.roles.includes('super_admin')) {
      if (target.department_id !== req.user.departmentId) {
        throw new AppError(403, 'HOD can only manage teachers in their own department');
      }
      const rolesRes = await db.query(
        'SELECT role FROM user_roles WHERE user_id = $1',
        [targetId]
      );
      const targetRoles = rolesRes.rows.map((r) => r.role);
      if (targetRoles.includes('super_admin') || targetRoles.includes('hod')) {
        throw new AppError(403, 'HOD cannot change status of an HOD or Super Admin');
      }
    }

    const updated = await db.query(
      `UPDATE users
       SET status = $1,
           token_version = CASE WHEN $1 = 'disabled' THEN token_version + 1 ELSE token_version END,
           updated_at = NOW()
       WHERE id = $2
       RETURNING id, employee_id, name, email, status`,
      [status, targetId]
    );

    res.json({ user: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/resend-activation',
  requireRoles('super_admin', 'hod'),
  async (req, res, next) => {
    try {
      const targetId = Number(req.params.id);
      const userRes = await db.query(
        'SELECT id, name, email, department_id, status FROM users WHERE id = $1',
        [targetId]
      );
      if (userRes.rowCount === 0) {
        throw new AppError(404, 'User not found');
      }
      const target = userRes.rows[0];
      if (
        !req.user.roles.includes('super_admin') &&
        target.department_id !== req.user.departmentId
      ) {
        throw new AppError(403, 'Forbidden for users outside your department');
      }
      if (target.status !== 'pending_activation') {
        throw new AppError(400, 'User account is already activated or disabled');
      }

      const rawToken = generateRandomToken();
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

      await db.query(
        `UPDATE users
         SET activation_token_hash = $1, activation_expires_at = $2, updated_at = NOW()
         WHERE id = $3`,
        [tokenHash, expiresAt, targetId]
      );

      await sendActivationEmail({ name: target.name, email: target.email, token: rawToken });
      res.json({ message: 'Activation link sent' });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
