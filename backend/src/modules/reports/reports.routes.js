const express = require('express');
const { authenticate } = require('../../middleware/auth');
const reportsService = require('./reports.service');

const router = express.Router();
router.use(authenticate);

router.get('/summary', async (req, res, next) => {
  try {
    const data = await reportsService.getSummaryReport(req.user, req.query);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/defaulters', async (req, res, next) => {
  try {
    const data = await reportsService.getDefaultersReport(req.user, req.query);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/export/excel', async (req, res, next) => {
  try {
    const buffer = await reportsService.exportExcelReport(req.user, req.query);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="attendance_report.xlsx"'
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

router.get('/export/pdf', async (req, res, next) => {
  try {
    const buffer = await reportsService.exportPdfReport(req.user, req.query);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="attendance_report.pdf"'
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
