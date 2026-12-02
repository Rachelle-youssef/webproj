'use strict';

const { createApp } = require('../src/app');
const db = require('../src/DAL/db');
const { cleanDatabase, createUser, signIn } = require('./helpers');
const app = createApp();
beforeEach(cleanDatabase);
afterAll(() => db.close());

test('profile milestone count includes all completed rows belonging to this donor only', async () => {
  const donor = await createUser();
  const other = await createUser();
  for (let i = 0; i < 10; i++)
    await db.query('INSERT INTO blood_donations (donor_id,status) VALUES (?,?)', [
      donor.id,
      'completed'
    ]);
  for (const status of ['invited', 'pending', 'accepted', 'declined', 'cancelled'])
    await db.query('INSERT INTO blood_donations (donor_id,status) VALUES (?,?)', [
      donor.id,
      status
    ]);
  await db.query('INSERT INTO blood_donations (donor_id,status) VALUES (?,?)', [
    other.id,
    'completed'
  ]);
  const agent = await signIn(app, donor);
  const response = await agent.get('/api/v1/blood-donations?status=completed&limit=1');
  expect(response.status).toBe(200);
  expect(response.body.data).toHaveLength(1);
  expect(response.body.meta.total).toBe(10);
  expect(response.body.data[0]).toMatchObject({
    status: 'completed',
    donor: { id: donor.id }
  });
});
test('a new donor has zero completed collections', async () => {
  const agent = await signIn(app, await createUser());
  const response = await agent.get('/api/v1/blood-donations?status=completed&limit=1');
  expect(response.status).toBe(200);
  expect(response.body.meta.total).toBe(0);
});
