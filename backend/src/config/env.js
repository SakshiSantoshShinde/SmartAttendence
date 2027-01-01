const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/smart_attendance',
  dbSsl: process.env.DB_SSL === 'true',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET || 'dev_access_secret_change_in_production_32',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || 'dev_refresh_secret_change_in_production_32',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '1h',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  allowedEmailDomain: (process.env.ALLOWED_EMAIL_DOMAIN || 'ritindia.edu').toLowerCase(),
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  superAdmin: {
    name: process.env.SUPER_ADMIN_NAME || 'System Super Admin',
    employeeId: process.env.SUPER_ADMIN_EMPLOYEE_ID || 'SA001',
    email: (process.env.SUPER_ADMIN_EMAIL || 'admin@ritindia.edu').toLowerCase(),
    password: process.env.SUPER_ADMIN_PASSWORD || 'ChangeMe@123',
  },
  appBaseUrl: process.env.APP_BASE_URL || 'http://localhost:4000',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'Smart Attendance <no-reply@ritindia.edu>',
  },
};

module.exports = env;
