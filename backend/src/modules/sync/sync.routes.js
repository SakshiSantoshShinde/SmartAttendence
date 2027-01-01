const express = require('express');
const { z } = require('zod');
const { authenticate } = require('../../middleware/auth');
const syncService = require('./sync.service');

const router = express.Router();
router.use(authenticate);

const batchSyncSchema = z.object({
  sessions: z
    .array(
      z.object({
        sessionId: z.string().uuid(),
        assignmentId: z.coerce.number().int().positive(),
        sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
        endTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
        scheduledSlotId: z.coerce.number().int().positive().nullable().optional(),
        replacedSlotId: z.coerce.number().int().positive().nullable().optional(),
        isExtra: z.boolean().optional(),
        presentEntries: z
          .array(
            z.object({
              studentId: z.coerce.number().int().positive(),
              method: z.enum(['scan', 'manual']).default('scan'),
            })
          )
          .default([]),
      })
    )
    .min(1)
    .max(50),
});

router.get('/bundle', async (req, res, next) => {
  try {
    const bundle = await syncService.getOfflineSyncBundle(req.user.id);
    res.json(bundle);
  } catch (err) {
    next(err);
  }
});

router.post('/sessions', async (req, res, next) => {
  try {
    const body = batchSyncSchema.parse(req.body);
    const result = await syncService.syncPendingSessions(req.user, body.sessions);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
