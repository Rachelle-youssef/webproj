// A small invalidation signal. It contains no account or medical data.
'use strict';
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const events = new EventEmitter();
const boot = randomUUID();
let revision = 0;
module.exports = {
  changed: () => {
    revision++;
    events.emit('change');
  },
  wake: () => events.emit('change'),
  subscribe: (listener) => {
    events.on('change', listener);
    return () => events.removeListener('change', listener);
  },
  current: () => `${boot}:${revision}`
};
