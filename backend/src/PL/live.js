// Native WebSocket transport: session cookie stays under /api; REST still handles writes.
'use strict';
const { ServerResponse } = require('node:http');
const { WebSocketServer, WebSocket } = require('ws');
const live = require('../BLL/live.bll');
const config = require('../config');
const { appUrl } = require('../config/email');
const { sessionMiddleware, readSession } = require('./session');

// The visitor's address. Behind TRUST_PROXY reverse proxies (e.g. Caddy on AWS) the socket
// address is the proxy's, so read X-Forwarded-For the way Express's req.ip does:
// the entry TRUST_PROXY hops from the right, which the trusted proxy wrote itself.
function clientIp(req, socket) {
  if (!config.trustProxy) return socket.remoteAddress;
  const hops = String(req.headers['x-forwarded-for'] || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return hops.at(-config.trustProxy) || socket.remoteAddress;
}

function attachLive(server, { intervalMs = 2000 } = {}) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 1024,
    perMessageDeflate: false
  });
  const middleware = sessionMiddleware();
  const attempts = new Map();
  let running = false;
  let stopped = false;
  let onIdle = () => {};

  function reject(socket, status) {
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  }
  function send(ws, message) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 65536) return ws.terminate();
    ws.send(JSON.stringify(message));
  }
  async function upgrade(req, socket, head) {
    socket.on('error', () => {});
    const publicOnly = req.url === '/api/live/public';
    if (req.url !== '/api/live' && !publicOnly) return reject(socket, '404 Not Found');
    // Browsers supply Origin; cookies alone must never authorize a foreign website.
    const ownOrigin = `${config.isProduction ? 'https' : 'http'}://${req.headers.host}`;
    if (![appUrl, ownOrigin, ...config.corsOrigins].includes(req.headers.origin))
      return reject(socket, '403 Forbidden');
    const ip = clientIp(req, socket);
    const now = Date.now();
    for (const [key, row] of attempts) if (row.until < now) attempts.delete(key);
    const row = attempts.get(ip) || { count: 0, until: now + 60000 };
    if (attempts.size >= 1000 && !attempts.has(ip))
      return reject(socket, '429 Too Many Requests');
    attempts.set(ip, row);
    if (++row.count > 30 || wss.clients.size >= 1000)
      return reject(socket, '429 Too Many Requests');
    const timeout = setTimeout(() => socket.destroy(), 10000);
    try {
      // The normal express-session middleware verifies the signed cookie and loads MySQL.
      if (!publicOnly)
        await new Promise((resolve, fail) =>
          middleware(req, new ServerResponse(req), (error) =>
            error ? fail(error) : resolve()
          )
        );
      if (!publicOnly && !readSession(req)) return reject(socket, '401 Unauthorized');
      if (!publicOnly) await live.owner(req.sessionID);
      if (stopped || socket.destroyed) return socket.destroy();
      if (
        !publicOnly &&
        [...wss.clients].filter((ws) => ws.sessionId === req.sessionID).length >= 10
      )
        return reject(socket, '429 Too Many Requests');
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.sessionId = req.sessionID;
        ws.publicOnly = publicOnly;
        ws.signature = null;
        ws.alive = true;
        ws.on('error', () => {});
        ws.on('pong', () => {
          ws.alive = true;
        });
        // There are no client subscription IDs, rooms, SQL or write commands.
        ws.on('message', () => ws.close(1008, 'Use the REST API for actions.'));
      });
    } catch (error) {
      reject(
        socket,
        error.code === 'UNAUTHENTICATED' ? '401 Unauthorized' : '503 Service Unavailable'
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async function tick() {
    if (running || stopped) return;
    running = true;
    try {
      const snapshots = new Map();
      for (const ws of wss.clients) {
        if (stopped) break;
        if (ws.readyState !== WebSocket.OPEN) continue;
        try {
          // Recheck expiry, logout, password reset and account deactivation before each push.
          const user = ws.publicOnly ? null : await live.owner(ws.sessionId);
          const revision = live.revision();
          if (ws.revision !== revision) {
            send(ws, { type: 'data-changed', revision });
            ws.revision = revision;
          }
          if (!user) continue;
          if (!snapshots.has(user.id)) snapshots.set(user.id, await live.snapshot(user));
          const snapshot = snapshots.get(user.id);
          const signature = JSON.stringify(snapshot);
          if (signature !== ws.signature) {
            send(ws, { type: 'notifications', ...snapshot });
            ws.signature = signature;
          }
        } catch (error) {
          if (error.code === 'UNAUTHENTICATED') ws.close(4001, 'Session ended.');
          else ws.close(1011, 'Live updates unavailable.');
        }
      }
    } finally {
      running = false;
      onIdle();
    }
  }
  const timer = setInterval(tick, intervalMs);
  let changeTimer;
  const stopChanges = live.subscribe(() => {
    clearTimeout(changeTimer);
    changeTimer = setTimeout(tick, 75);
  });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 30000);
  timer.unref();
  heartbeat.unref();
  server.on('upgrade', upgrade);
  return async () => {
    stopped = true;
    clearInterval(timer);
    clearTimeout(changeTimer);
    stopChanges();
    clearInterval(heartbeat);
    server.removeListener('upgrade', upgrade);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
    if (running)
      await new Promise((resolve) => {
        onIdle = resolve;
      });
  };
}
module.exports = { attachLive };
