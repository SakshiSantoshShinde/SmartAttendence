const express = require('express');
const multer = require('multer');
const { authenticate } = require('../../middleware/auth');
const { requireRoles } = require('../../middleware/rbac');
const { AppError } = require('../../utils/errors');
const { buildTemplateBuffer } = require('./templates');
const uploadsService = require('./uploads.service');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

router.use(authenticate);

function requireUploadedFile(req) {
  if (!req.file || !req.file.buffer) {
    throw new AppError(400, 'Please attach an Excel (.xlsx) file under field "file"');
  }
  return req.file.buffer;
}

router.get('/templates/:type', async (req, res, next) => {
  try {
    const type = String(req.params.type || '').toLowerCase();
    const tpl = await buildTemplateBuffer(type);
    if (!tpl) {
      throw new AppError(404, 'Unknown template type. Use hods, teachers, students, or timetable.');
    }
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${tpl.filename}"`);
    res.send(tpl.buffer);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/hods',
  requireRoles('super_admin'),
  upload.single('file'),
  async (req, res, next) => {
    try {
      const buffer = requireUploadedFile(req);
      const result = await uploadsService.processHodsUpload(buffer);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/teachers',
  requireRoles('hod'),
  upload.single('file'),
  async (req, res, next) => {
    try {
      const buffer = requireUploadedFile(req);
      const result = await uploadsService.processTeachersUpload(buffer, req.user);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/students',
  requireRoles('class_coordinator'),
  upload.single('file'),
  async (req, res, next) => {
    try {
      const buffer = requireUploadedFile(req);
      const result = await uploadsService.processStudentsUpload(
        buffer,
        req.user,
        req.body.divisionId
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/timetable',
  requireRoles('class_coordinator'),
  upload.single('file'),
  async (req, res, next) => {
    try {
      const buffer = requireUploadedFile(req);
      const result = await uploadsService.processTimetableUpload(
        buffer,
        req.user,
        req.body.divisionId,
        req.body.validFrom
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
