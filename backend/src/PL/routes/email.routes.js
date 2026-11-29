'use strict';
const router = require('express').Router();
const controller = require('../controllers/email.controller');
const rules = require('../validators/email.validators');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { limiter } = require('../middleware/security');
const config = require('../../config');
const limit = limiter({
  windowMinutes: 15,
  max: config.rateLimit.authMax,
  message: 'Too many email attempts. Please wait 15 minutes.'
});
router.get('/email-preferences', authenticate, controller.preferences);
router.patch(
  '/email-preferences',
  authenticate,
  validate(rules.preferences),
  controller.updatePreferences
);
router.post('/email-verification', authenticate, limit, controller.requestVerification);
router.post('/verify-email', limit, validate(rules.verify), controller.verify);
router.post('/forgot-password', limit, validate(rules.forgot), controller.forgot);
router.post('/reset-password', limit, validate(rules.reset), controller.reset);
module.exports = router;
