const bcrypt = require('bcryptjs');
const { OAuth2Client } = require('google-auth-library');
const db = require('../../config/db');
const env = require('../../config/env');
const { AppError } = require('../../utils/errors');
const {
  generateRandomToken,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  isAllowedCollegeEmail,
} = require('../../utils/tokens');
const { sendPasswordResetEmail } = require('./mailer');

const googleClient = new OAuth2Client(env.googleClientId || undefined);

async function fetchUserBundle(userId, client = db) {
  const userRes = await client.query(
    `SELECT u.id, u.employee_id, u.name, u.email, u.department_id, u.status, u.token_version,
            d.name AS department_name, d.code AS department_code,
            p.id AS programme_id, p.name AS programme_name
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     LEFT JOIN programmes p ON p.id = d.programme_id
     WHERE u.id = $1`,
    [userId]
  );

  if (userRes.rowCount === 0) {
    return null;
  }

  const user = userRes.rows[0];
  const rolesRes = await client.query(
    'SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role',
    [userId]
  );
  const coordRes = await client.query(
    `SELECT d.id, d.name, d.year, d.semester, d.academic_year, d.department_id
     FROM divisions d
     WHERE d.coordinator_id = $1 AND d.is_active = TRUE
     ORDER BY d.year, d.semester, d.name`,
    [userId]
  );

  const roles = rolesRes.rows.map((r) => r.role);
  return {
    user,
    roles,
    coordinatedDivisions: coordRes.rows,
  };
}

function formatAuthResponse(bundle) {
  const { user, roles, coordinatedDivisions } = bundle;
  const accessToken = signAccessToken(user, roles);
  const refreshToken = signRefreshToken(user);

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      employeeId: user.employee_id,
      name: user.name,
      email: user.email,
      departmentId: user.department_id,
      departmentName: user.department_name,
      departmentCode: user.department_code,
      programmeId: user.programme_id,
      programmeName: user.programme_name,
      status: user.status,
      roles,
      coordinatedDivisions,
    },
  };
}

async function loginWithPassword({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const res = await db.query(
    'SELECT id, password_hash, status FROM users WHERE LOWER(email) = $1',
    [normalizedEmail]
  );

  if (res.rowCount === 0) {
    throw new AppError(401, 'Invalid email or password');
  }

  const user = res.rows[0];
  if (user.status === 'disabled') {
    throw new AppError(403, 'Your account has been disabled. Contact your HOD or Admin.');
  }
  if (user.status === 'pending_activation' || !user.password_hash) {
    throw new AppError(
      403,
      'Account not activated yet. Use your activation link or sign in with Google.'
    );
  }

  const matches = await bcrypt.compare(password, user.password_hash);
  if (!matches) {
    throw new AppError(401, 'Invalid email or password');
  }

  const bundle = await fetchUserBundle(user.id);
  return formatAuthResponse(bundle);
}

async function verifyGoogleIdToken(idToken) {
  const verifyOptions = { idToken };
  if (env.googleClientId) {
    verifyOptions.audience = env.googleClientId;
  }
  const ticket = await googleClient.verifyIdToken(verifyOptions);
  return ticket.getPayload();
}

async function loginWithGoogle({ idToken }, tokenVerifier = verifyGoogleIdToken) {
  let payload;
  try {
    payload = await tokenVerifier(idToken);
  } catch (_err) {
    throw new AppError(401, 'Invalid Google ID token');
  }

  if (!payload || !payload.email || !payload.email_verified) {
    throw new AppError(401, 'Google account email is not verified');
  }

  const email = payload.email.trim().toLowerCase();
  if (!isAllowedCollegeEmail(email)) {
    throw new AppError(
      403,
      `Only @${env.allowedEmailDomain} college Google accounts are permitted`
    );
  }

  const userRes = await db.query(
    'SELECT id, status FROM users WHERE LOWER(email) = $1',
    [email]
  );

  if (userRes.rowCount === 0) {
    throw new AppError(
      403,
      'No staff account found for this email. Ask your HOD or Super Admin to create your account.'
    );
  }

  const user = userRes.rows[0];
  if (user.status === 'disabled') {
    throw new AppError(403, 'Your account has been disabled. Contact your HOD or Admin.');
  }

  if (user.status === 'pending_activation') {
    await db.query(
      `UPDATE users
       SET status = 'active',
           activation_token_hash = NULL,
           activation_expires_at = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [user.id]
    );
  }

  const bundle = await fetchUserBundle(user.id);
  return formatAuthResponse(bundle);
}

async function refreshSession({ refreshToken }) {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch (_err) {
    throw new AppError(401, 'Invalid or expired refresh token');
  }

  if (payload.type !== 'refresh') {
    throw new AppError(401, 'Invalid token type');
  }

  const bundle = await fetchUserBundle(payload.sub);
  if (!bundle) {
    throw new AppError(401, 'User account not found');
  }
  if (bundle.user.status !== 'active') {
    throw new AppError(403, 'Account is disabled or not active');
  }
  if (bundle.user.token_version !== payload.tokenVersion) {
    throw new AppError(401, 'Session has been revoked');
  }

  return formatAuthResponse(bundle);
}

async function logoutUser(userId) {
  await db.query(
    'UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1',
    [userId]
  );
}

async function verifyActivationToken(rawToken) {
  const tokenHash = hashToken(rawToken);
  const res = await db.query(
    `SELECT id, name, email, status, activation_expires_at
     FROM users
     WHERE activation_token_hash = $1`,
    [tokenHash]
  );

  if (res.rowCount === 0) {
    throw new AppError(400, 'Invalid activation link');
  }

  const user = res.rows[0];
  if (user.status === 'disabled') {
    throw new AppError(403, 'Account is disabled');
  }
  if (!user.activation_expires_at || new Date(user.activation_expires_at) < new Date()) {
    throw new AppError(400, 'Activation link has expired');
  }

  return { name: user.name, email: user.email };
}

async function activateAccount({ token, password }) {
  const tokenHash = hashToken(token);
  const res = await db.query(
    `SELECT id, status, activation_expires_at
     FROM users
     WHERE activation_token_hash = $1`,
    [tokenHash]
  );

  if (res.rowCount === 0) {
    throw new AppError(400, 'Invalid activation token');
  }

  const user = res.rows[0];
  if (user.status === 'disabled') {
    throw new AppError(403, 'Account is disabled');
  }
  if (!user.activation_expires_at || new Date(user.activation_expires_at) < new Date()) {
    throw new AppError(400, 'Activation link has expired');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await db.query(
    `UPDATE users
     SET password_hash = $1,
         status = 'active',
         activation_token_hash = NULL,
         activation_expires_at = NULL,
         updated_at = NOW()
     WHERE id = $2`,
    [passwordHash, user.id]
  );

  const bundle = await fetchUserBundle(user.id);
  return formatAuthResponse(bundle);
}

async function requestPasswordReset({ email }) {
  const normalizedEmail = email.trim().toLowerCase();
  const res = await db.query(
    'SELECT id, name, email, status FROM users WHERE LOWER(email) = $1',
    [normalizedEmail]
  );

  if (res.rowCount === 0 || res.rows[0].status === 'disabled') {
    return { message: 'If the account exists, a password reset link has been sent.' };
  }

  const user = res.rows[0];
  const rawToken = generateRandomToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  await db.query(
    `UPDATE users
     SET reset_token_hash = $1, reset_expires_at = $2, updated_at = NOW()
     WHERE id = $3`,
    [tokenHash, expiresAt, user.id]
  );

  await sendPasswordResetEmail({
    name: user.name,
    email: user.email,
    token: rawToken,
  });

  return {
    message: 'If the account exists, a password reset link has been sent.',
    ...(env.nodeEnv === 'test' ? { devResetToken: rawToken } : {}),
  };
}

async function resetPassword({ token, newPassword }) {
  const tokenHash = hashToken(token);
  const res = await db.query(
    `SELECT id, status, reset_expires_at
     FROM users
     WHERE reset_token_hash = $1`,
    [tokenHash]
  );

  if (res.rowCount === 0) {
    throw new AppError(400, 'Invalid password reset token');
  }

  const user = res.rows[0];
  if (user.status === 'disabled') {
    throw new AppError(403, 'Account is disabled');
  }
  if (!user.reset_expires_at || new Date(user.reset_expires_at) < new Date()) {
    throw new AppError(400, 'Password reset token has expired');
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await db.query(
    `UPDATE users
     SET password_hash = $1,
         status = 'active',
         reset_token_hash = NULL,
         reset_expires_at = NULL,
         token_version = token_version + 1,
         updated_at = NOW()
     WHERE id = $2`,
    [passwordHash, user.id]
  );

  return { message: 'Password reset successful. Please sign in.' };
}

module.exports = {
  fetchUserBundle,
  loginWithPassword,
  loginWithGoogle,
  refreshSession,
  logoutUser,
  verifyActivationToken,
  activateAccount,
  requestPasswordReset,
  resetPassword,
};
