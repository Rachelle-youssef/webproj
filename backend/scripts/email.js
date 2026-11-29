'use strict';
require('dotenv').config({ quiet: true });
const email = require('../src/BLL/email.bll');
const db = require('../src/DAL/db');
(async () => {
  try {
    const command = process.argv[2];
    if (command === 'check')
      console.log(
        'Email connection/configuration ready. Mode:',
        await email.checkTransport()
      );
    else {
      await email.checkSetup();
      if (command === 'run') await email.processPending();
      if (command === 'retry') {
        await email.retryFailed();
        await email.processPending();
      }
      console.table(await email.status());
    }
  } finally {
    await db.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
