const express = require('express');
const { z } = require('zod');
const { authenticate } = require('../../middleware/auth');
const attendanceService = require('./attendance.service');

const router = express.Router();
router.use(authenticate);

const submitSchema = z.object({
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
});

const editSchema = z.object({
  updates: z
    .array(
      z.object({
        studentId: z.coerce.number().int().positive(),
        status: z.enum(['present', 'absent']),
        method: z.enum(['scan', 'manual', 'auto_absent']).optional(),
      })
    )
    .min(1),
});

router.get('/roster', async (req, res, next) => {
  try {
    const divisionId = z.coerce.number().int().positive().parse(req.query.divisionId);
    const batchId = req.query.batchId
      ? z.coerce.number().int().positive().parse(req.query.batchId)
      : null;

    const result = await attendanceService.getRosterForClass({
      divisionId,
      batchId,
      user: req.user,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/sessions', async (req, res, next) => {
  try {
    const body = submitSchema.parse(req.body);
    const result = await attendanceService.submitSession(req.user, body);
    res.status(result.deduplicated ? 200 : 201).json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/sessions', async (req, res, next) => {
  try {
    const result = await attendanceService.listSessions(req.user, {
      date: req.query.date,
      divisionId: req.query.divisionId,
      subjectId: req.query.subjectId,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/sessions/:id', async (req, res, next) => {
  try {
    const sessionId = z.string().uuid().parse(req.params.id);
    const result = await attendanceService.getSessionDetails(sessionId, req.user);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.put('/sessions/:id', async (req, res, next) => {
  try {
    const sessionId = z.string().uuid().parse(req.params.id);
    const body = editSchema.parse(req.body);
    const result = await attendanceService.editSessionAttendance(
      sessionId,
      req.user,
      body.updates
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
