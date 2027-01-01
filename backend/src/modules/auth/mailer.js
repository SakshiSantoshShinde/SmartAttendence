const nodemailer = require('nodemailer');
const env = require('../../config/env');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (!env.smtp.host) return null;

  transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    auth: env.smtp.user
      ? { user: env.smtp.user, pass: env.smtp.pass }
      : undefined,
  });
  return transporter;
}

async function sendMail({ to, subject, text, html }) {
  const tx = getTransporter();
  if (!tx) {
    if (env.nodeEnv !== 'test') {
      console.log(`[MAILER-DEV] To: ${to} | Subject: ${subject}\n${text}`);
    }
    return { delivered: false, devLogged: true };
  }
  await tx.sendMail({
    from: env.smtp.from,
    to,
    subject,
    text,
    html,
  });
  return { delivered: true };
}

async function sendActivationEmail({ name, email, token }) {
  const link = `${env.appBaseUrl}/activate?token=${encodeURIComponent(token)}`;
  return sendMail({
    to: email,
    subject: 'Activate your RIT Smart Attendance Account',
    text: `Hello ${name},\n\nActivate your account and set your password using this link:\n${link}\n\nOr sign in directly using your @${env.allowedEmailDomain} Google account.`,
    html: `<p>Hello ${name},</p><p>Activate your account and set your password: <a href="${link}">${link}</a></p><p>Or sign in with your @${env.allowedEmailDomain} Google account.</p>`,
  });
}

async function sendPasswordResetEmail({ name, email, token }) {
  const link = `${env.appBaseUrl}/reset-password?token=${encodeURIComponent(token)}`;
  return sendMail({
    to: email,
    subject: 'Reset your RIT Smart Attendance Password',
    text: `Hello ${name},\n\nReset your password using this link (valid for 1 hour):\n${link}`,
    html: `<p>Hello ${name},</p><p>Reset your password using this link (valid for 1 hour): <a href="${link}">${link}</a></p>`,
  });
}

module.exports = {
  sendActivationEmail,
  sendPasswordResetEmail,
};
