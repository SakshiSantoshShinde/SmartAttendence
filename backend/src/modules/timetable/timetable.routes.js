const express = require('express');
const { authenticate } = require('../../middleware/auth');
const timetableService = require('./timetable.service');

const router = express.Router();
router.use(authenticate);

router.get('/today', async (req, res, next) => {
  try {
    const result = await timetableService.getTodayTimetable(req.user.id, {
      date: req.query.date,
      time: req.query.time,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/change-options', async (req, res, next) => {
  try {
    const result = await timetableService.getChangeLectureOptions(req.user.id, {
      date: req.query.date,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/division/:divisionId', async (req, res, next) => {
  try {
    const result = await timetableService.getDivisionTimetable(
      Number(req.params.divisionId),
      { asOfDate: req.query.asOfDate, user: req.user }
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
