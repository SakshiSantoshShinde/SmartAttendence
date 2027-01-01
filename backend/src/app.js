const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const authRoutes = require('./modules/auth/auth.routes');
const academicRoutes = require('./modules/academic/academic.routes');
const usersRoutes = require('./modules/users/users.routes');
const studentsRoutes = require('./modules/students/students.routes');
const uploadsRoutes = require('./modules/uploads/uploads.routes');
const timetableRoutes = require('./modules/timetable/timetable.routes');
const attendanceRoutes = require('./modules/attendance/attendance.routes');
const syncRoutes = require('./modules/sync/sync.routes');
const reportsRoutes = require('./modules/reports/reports.routes');
const { errorHandler } = require('./middleware/errorHandler');

function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'smart-attendance-api' });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/academic', academicRoutes);
  app.use('/api/v1/users', usersRoutes);
  app.use('/api/v1/students', studentsRoutes);
  app.use('/api/v1/uploads', uploadsRoutes);
  app.use('/api/v1/timetable', timetableRoutes);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/sync', syncRoutes);
  app.use('/api/v1/reports', reportsRoutes);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
