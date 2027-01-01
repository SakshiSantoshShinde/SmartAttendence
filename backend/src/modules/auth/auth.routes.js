const express = require('express');
const { z } = require('zod');
const authService = require('./auth.service');
const { authenticate } = require('../../middleware/auth');
const { authRateLimiter } = require('../../middleware/rateLimit');

const router = express.Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const googleSchema = z.object({
  idToken: z.string().min(10),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const activateSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

router.post('/login', authRateLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const result = await authService.loginWithPassword(body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/google', authRateLimiter, async (req, res, next) => {
  try {
    const body = googleSchema.parse(req.body);
    const result = await authService.loginWithGoogle(body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const body = refreshSchema.parse(req.body);
    const result = await authService.refreshSession(body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    await authService.logoutUser(req.user.id);
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});

router.get('/activate/verify', async (req, res, next) => {
  try {
    const token = z.string().min(10).parse(req.query.token);
    const result = await authService.verifyActivationToken(token);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/activate', authRateLimiter, async (req, res, next) => {
  try {
    const body = activateSchema.parse(req.body);
    const result = await authService.activateAccount(body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', authRateLimiter, async (req, res, next) => {
  try {
    const body = forgotSchema.parse(req.body);
    const result = await authService.requestPasswordReset(body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', authRateLimiter, async (req, res, next) => {
  try {
    const body = resetSchema.parse(req.body);
    const result = await authService.resetPassword(body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const bundle = await authService.fetchUserBundle(req.user.id);
    res.json({
      user: {
        id: bundle.user.id,
        employeeId: bundle.user.employee_id,
        name: bundle.user.name,
        email: bundle.user.email,
        departmentId: bundle.user.department_id,
        departmentName: bundle.user.department_name,
        departmentCode: bundle.user.department_code,
        programmeId: bundle.user.programme_id,
        programmeName: bundle.user.programme_name,
        status: bundle.user.status,
        roles: bundle.roles,
        coordinatedDivisions: bundle.coordinatedDivisions,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
