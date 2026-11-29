// Live delivery reads committed data; it never changes a donation or request.
'use strict';
const sessions = require('./sessions.bll');
const auth = require('./auth.bll');
const notifications = require('../DAL/notifications.dal');
const liveChanges = require('../shared/liveChanges');
const { UnauthenticatedError } = require('../shared/errors');

async function owner(sessionId) {
  const session = await sessions.find(sessionId);
  if (!session || session.expiresAt <= Date.now()) throw new UnauthenticatedError();
  return auth.getSessionUser(session.userId, session.sessionVersion);
}

module.exports = {
  owner,
  revision: liveChanges.current,
  subscribe: liveChanges.subscribe,
  snapshot: (user) => notifications.liveSnapshot(user.id)
};
