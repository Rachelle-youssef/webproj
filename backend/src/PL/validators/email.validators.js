'use strict';
const { body } = require('express-validator');
const { fields } = require('./users.validators');
const token = () =>
  body('token')
    .isString()
    .bail()
    .matches(/^[A-Za-z0-9_-]{43}$/)
    .withMessage('must be a valid email link token');
module.exports = {
  preferences: [
    body('notifications').isBoolean().toBoolean(),
    body('urgent_alerts').isBoolean().toBoolean()
  ],
  forgot: [fields.email()],
  verify: [token()],
  reset: [token(), fields.newPassword('new_password')]
};
