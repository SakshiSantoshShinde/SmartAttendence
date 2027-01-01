const express = require('express');
const { z } = require('zod');
const db = require('../../config/db');
const { authenticate } = require('../../middleware/auth');
const { requireRoles } = require('../../middleware/rbac');
const { AppError } = require('../../utils/errors');

const router = express.Router();

router.use(authenticate);

const programmeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(30).toUpperCase(),
});

const departmentSchema = z.object({
  programmeId: z.coerce.number().int().positive(),
  name: z.string().trim().min(2).max(150),
  code: z.string().trim().min(1).max(30).toUpperCase(),
});

const divisionSchema = z.object({
  departmentId: z.coerce.number().int().positive(),
  year: z.coerce.number().int().min(1).max(6),
  semester: z.coerce.number().int().min(1).max(12),
  name: z.string().trim().min(1).max(30).toUpperCase(),
  academicYear: z.string().trim().min(4).max(20),
  batches: z.array(z.string().trim().min(1).max(30)).optional(),
});

const coordinatorSchema = z.object({
  teacherId: z.coerce.number().int().positive(),
});

const holidaySchema = z.object({
  holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
  name: z.string().trim().min(2).max(150),
});

router.get('/programmes', async (_req, res, next) => {
  try {
    const result = await db.query(
      'SELECT id, name, code, created_at FROM programmes ORDER BY name'
    );
    res.json({ programmes: result.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/programmes', requireRoles('super_admin'), async (req, res, next) => {
  try {
    const body = programmeSchema.parse(req.body);
    const result = await db.query(
      `INSERT INTO programmes (name, code)
       VALUES ($1, $2)
       RETURNING id, name, code, created_at`,
      [body.name, body.code]
    );
    res.status(201).json({ programme: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/departments', async (req, res, next) => {
  try {
    const programmeId = req.query.programmeId ? Number(req.query.programmeId) : null;
    const params = [];
    let where = '';
    if (programmeId) {
      params.push(programmeId);
      where = 'WHERE d.programme_id = $1';
    }
    const result = await db.query(
      `SELECT d.id, d.programme_id, p.name AS programme_name, p.code AS programme_code,
              d.name, d.code, d.created_at
       FROM departments d
       JOIN programmes p ON p.id = d.programme_id
       ${where}
       ORDER BY p.name, d.name`,
      params
    );
    res.json({ departments: result.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/departments', requireRoles('super_admin'), async (req, res, next) => {
  try {
    const body = departmentSchema.parse(req.body);
    const progRes = await db.query('SELECT id FROM programmes WHERE id = $1', [
      body.programmeId,
    ]);
    if (progRes.rowCount === 0) {
      throw new AppError(404, 'Programme not found');
    }

    const result = await db.query(
      `INSERT INTO departments (programme_id, name, code)
       VALUES ($1, $2, $3)
       RETURNING id, programme_id, name, code, created_at`,
      [body.programmeId, body.name, body.code]
    );
    res.status(201).json({ department: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/divisions', async (req, res, next) => {
  try {
    const params = [];
    const conditions = ['d.is_active = TRUE'];

    if (!req.user.roles.includes('super_admin')) {
      if (req.user.roles.includes('hod') && req.user.departmentId) {
        params.push(req.user.departmentId);
        conditions.push(`d.department_id = $${params.length}`);
      } else if (req.user.roles.includes('class_coordinator')) {
        params.push(req.user.id);
        conditions.push(`d.coordinator_id = $${params.length}`);
      }
    }

    if (req.query.departmentId) {
      params.push(Number(req.query.departmentId));
      conditions.push(`d.department_id = $${params.length}`);
    }

    const result = await db.query(
      `SELECT d.id, d.department_id, dept.name AS department_name, dept.code AS department_code,
              d.year, d.semester, d.name, d.academic_year, d.coordinator_id,
              u.name AS coordinator_name, u.employee_id AS coordinator_employee_id,
              COALESCE(
                (SELECT json_agg(json_build_object('id', b.id, 'name', b.name) ORDER BY b.name)
                 FROM batches b WHERE b.division_id = d.id),
                '[]'::json
              ) AS batches
       FROM divisions d
       JOIN departments dept ON dept.id = d.department_id
       LEFT JOIN users u ON u.id = d.coordinator_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY d.year, d.semester, d.name`,
      params
    );
    res.json({ divisions: result.rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/divisions',
  requireRoles('super_admin', 'hod'),
  async (req, res, next) => {
    try {
      const body = divisionSchema.parse(req.body);
      if (
        !req.user.roles.includes('super_admin') &&
        req.user.departmentId !== body.departmentId
      ) {
        throw new AppError(403, 'HOD can only create divisions in their own department');
      }

      const division = await db.withTransaction(async (client) => {
        const divRes = await client.query(
          `INSERT INTO divisions (department_id, year, semester, name, academic_year)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, department_id, year, semester, name, academic_year, coordinator_id, is_active`,
          [body.departmentId, body.year, body.semester, body.name, body.academicYear]
        );
        const created = divRes.rows[0];
        const createdBatches = [];
        for (const batchName of body.batches || []) {
          const bRes = await client.query(
            `INSERT INTO batches (division_id, name)
             VALUES ($1, $2)
             ON CONFLICT (division_id, name) DO UPDATE SET name = EXCLUDED.name
             RETURNING id, name`,
            [created.id, batchName.toUpperCase()]
          );
          createdBatches.push(bRes.rows[0]);
        }
        return { ...created, batches: createdBatches };
      });

      res.status(201).json({ division });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/divisions/:id/coordinator',
  requireRoles('hod'),
  async (req, res, next) => {
    try {
      const divisionId = Number(req.params.id);
      const { teacherId } = coordinatorSchema.parse(req.body);

      const updated = await db.withTransaction(async (client) => {
        const divRes = await client.query(
          'SELECT id, department_id, coordinator_id FROM divisions WHERE id = $1',
          [divisionId]
        );
        if (divRes.rowCount === 0) {
          throw new AppError(404, 'Division not found');
        }
        const division = divRes.rows[0];
        if (division.department_id !== req.user.departmentId) {
          throw new AppError(403, 'HOD can only assign coordinators in their own department');
        }

        const teacherRes = await client.query(
          `SELECT u.id, u.name, u.department_id, u.status
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           WHERE u.id = $1 AND ur.role = 'teacher'`,
          [teacherId]
        );
        if (teacherRes.rowCount === 0) {
          throw new AppError(404, 'Teacher not found');
        }
        const teacher = teacherRes.rows[0];
        if (teacher.department_id !== req.user.departmentId) {
          throw new AppError(400, 'Coordinator must belong to the same department');
        }
        if (teacher.status === 'disabled') {
          throw new AppError(400, 'Cannot assign a disabled teacher as coordinator');
        }

        const previousCoordinatorId = division.coordinator_id;
        await client.query(
          'UPDATE divisions SET coordinator_id = $1 WHERE id = $2',
          [teacherId, divisionId]
        );

        await client.query(
          `INSERT INTO user_roles (user_id, role)
           VALUES ($1, 'class_coordinator')
           ON CONFLICT (user_id, role) DO NOTHING`,
          [teacherId]
        );

        if (previousCoordinatorId && previousCoordinatorId !== teacherId) {
          const otherRes = await client.query(
            'SELECT id FROM divisions WHERE coordinator_id = $1 AND is_active = TRUE LIMIT 1',
            [previousCoordinatorId]
          );
          if (otherRes.rowCount === 0) {
            await client.query(
              "DELETE FROM user_roles WHERE user_id = $1 AND role = 'class_coordinator'",
              [previousCoordinatorId]
            );
          }
        }

        return {
          divisionId,
          coordinatorId: teacherId,
          coordinatorName: teacher.name,
          previousCoordinatorId,
        };
      });

      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/holidays', async (_req, res, next) => {
  try {
    const result = await db.query(
      'SELECT id, holiday_date, name, created_at FROM holidays ORDER BY holiday_date'
    );
    res.json({ holidays: result.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/holidays', requireRoles('super_admin'), async (req, res, next) => {
  try {
    const body = holidaySchema.parse(req.body);
    const result = await db.query(
      `INSERT INTO holidays (holiday_date, name, created_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (holiday_date) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, holiday_date, name, created_at`,
      [body.holidayDate, body.name, req.user.id]
    );
    res.status(201).json({ holiday: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/holidays/:id', requireRoles('super_admin'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const result = await db.query('DELETE FROM holidays WHERE id = $1 RETURNING id', [id]);
    if (result.rowCount === 0) {
      throw new AppError(404, 'Holiday not found');
    }
    res.json({ deletedId: id });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
