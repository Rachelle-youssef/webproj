'use strict';
const emailBLL = require('../../BLL/email.bll');
const { EmailPreferencesDTO, EmailTokenDTO } = require('../../DTO/email.dto');
const { endSession } = require('../session');
const { ok } = require('../respond');
async function preferences(req, res) {
  ok(res, await emailBLL.preferences(req.user));
}
async function updatePreferences(req, res) {
  ok(
    res,
    await emailBLL.updatePreferences(req.user, new EmailPreferencesDTO(req.valid), req.ip)
  );
}
async function requestVerification(req, res) {
  ok(res, await emailBLL.requestVerification(req.user.id));
}
async function forgot(req, res) {
  ok(res, await emailBLL.forgotPassword(req.valid.email));
}
async function verify(req, res) {
  ok(res, await emailBLL.verifyEmail(new EmailTokenDTO(req.valid), req.ip));
}
async function reset(req, res) {
  const result = await emailBLL.resetPassword(new EmailTokenDTO(req.valid), req.ip);
  await endSession(req, res);
  ok(res, result);
}
module.exports = {
  preferences,
  updatePreferences,
  requestVerification,
  forgot,
  verify,
  reset
};
