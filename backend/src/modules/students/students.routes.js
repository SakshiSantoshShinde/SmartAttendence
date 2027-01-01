const express = require('express');
const { z } = require('zod');
const db = require('../../config/db');
const { authenticate } = require('../../middleware/auth');
const { requireRoles } = require('../../middleware/rbac');
const { AppError } = require('../../utils/errors');

const router = express.Router();
router.use(authenticate);

const promoteSchema = z.object({
  fromDivisionId: z.coerce.number().int().positive(),
  toDivisionId: z.coerce.number().int().positive(),
  heldBackStudentIds: z.array(z.coerce.number().int().positive()).default([]),
});

router.get('/', async (req, res, next) => {
  try {
    const divisionId = Number(req.query.divisionId);
    if (!divisionId) {
      throw new AppError(400, 'divisionId query parameter is required');
    }

    const divRes = await db.query(
      'SELECT id, department_id, coordinator_id FROM divisions WHERE id = $1',
      [divisionId]
    );
    if (divRes.rowCount === 0) {
      throw new AppError(404, 'Division not found');
    }
    const division = divRes.rows[0];

    const isSuper = req.user.roles.includes('super_admin');
    const isDeptHod =
      req.user.roles.includes('hod') && req.user.departmentId === division.department_id;
    const isCoord = division.coordinator_id === req.user.id;

    if (!isSuper && !isDeptHod && !isCoord) {
      const teachesRes = await db.query(
        `SELECT 1 FROM teaching_assignments
         WHERE teacher_id = $1 AND division_id = $2 AND is_active = TRUE LIMIT 1`,
        [req.user.id, divisionId]
      );
      if (teachesRes.rowCount === 0) {
        throw new AppError(403, 'Not authorized to view students of this division');
      }
    }

    const result = await db.query(
      `SELECT s.id, s.roll_number, s.barcode_value, s.name,
              e.division_id, e.batch_id, b.name AS batch_name, e.academic_year, e.status
       FROM enrolments e
       JOIN students s ON s.id = e.student_id
       LEFT JOIN batches b ON b.id = e.batch_id
       WHERE e.division_id = $1
       ORDER BY s.roll_number`,
      [divisionId]
    );

    res.json({ students: result.rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/promote',
  requireRoles('class_coordinator'),
  async (req, res, next) => {
    try {
      const body = promoteSchema.parse(req.body);
      if (body.fromDivisionId === body.toDivisionId) {
        throw new AppError(400, 'Source and target divisions must be different');
      }

      const summary = await db.withTransaction(async (client) => {
        const fromRes = await client.query(
          'SELECT id, department_id, semester, coordinator_id FROM divisions WHERE id = $1',
          [body.fromDivisionId]
        );
        const toRes = await client.query(
          'SELECT id, department_id, semester, academic_year FROM divisions WHERE id = $1',
          [body.toDivisionId]
        );

        if (fromRes.rowCount === 0 || toRes.rowCount === 0) {
          throw new AppError(404, 'Source or target division not found');
        }

        const fromDiv = fromRes.rows[0];
        const toDiv = toRes.rows[0];

        if (fromDiv.coordinator_id !== req.user.id) {
          throw new AppError(
            403,
            'You can only promote students from a division you coordinate'
          );
        }
        if (fromDiv.department_id !== toDiv.department_id) {
          throw new AppError(400, 'Target division must belong to the same department');
        }
        if (toDiv.semester <= fromDiv.semester) {
          throw new AppError(400, 'Target division semester must be greater than current semester');
        }

        const enrolRes = await client.query(
          `SELECT e.id, e.student_id, e.batch_id, b.name AS batch_name
           FROM enrolments e
           LEFT JOIN batches b ON b.id = e.batch_id
           WHERE e.division_id = $1 AND e.status = 'active'`,
          [body.fromDivisionId]
        );

        const heldBackSet = new Set(body.heldBackStudentIds);
        let promotedCount = 0;
        let heldBackCount = 0;

        for (const row of enrolRes.rows) {
          if (heldBackSet.has(row.student_id)) {
            await client.query(
              "UPDATE enrolments SET status = 'held_back' WHERE id = $1",
              [row.id]
            );
            heldBackCount += 1;
            continue;
          }

          let targetBatchId = null;
          if (row.batch_name) {
            const tbRes = await client.query(
              `INSERT INTO batches (division_id, name)
               VALUES ($1, $2)
               ON CONFLICT (division_id, name) DO UPDATE SET name = EXCLUDED.name
               RETURNING id`,
              [toDiv.id, row.batch_name]
            );
            targetBatchId = tbRes.rows[0].id;
          }

          await client.query(
            "UPDATE enrolments SET status = 'promoted' WHERE id = $1",
            [row.id]
          );

          await client.query(
            `INSERT INTO enrolments (student_id, division_id, batch_id, academic_year, status)
             VALUES ($1, $2, $3, $4, 'active')
             ON CONFLICT (student_id, division_id)
             DO UPDATE SET batch_id = EXCLUDED.batch_id, status = 'active'`,
            [row.student_id, toDiv.id, targetBatchId, toDiv.academic_year]
          );

          promotedCount += 1;
        }

        return {
          fromDivisionId: fromDiv.id,
          toDivisionId: toDiv.id,
          promotedCount,
          heldBackCount,
        };
      });

      res.json(summary);
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
