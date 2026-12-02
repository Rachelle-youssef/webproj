'use strict';
process.env.RATE_LIMIT_MAX = '10000';
const { createApp } = require('../src/app');
const db = require('../src/DAL/db');
const { CSRF, cleanDatabase, createUser, signIn } = require('./helpers');
const { assessScreening } = require('../src/BLL/donorScreening.bll');
const app = createApp();
const answers = {
  age: 'yes',
  weight: 'yes',
  well: 'yes',
  recent_donation: 'no',
  travel: 'no',
  tattoo: 'no',
  medication: 'no'
};
let donor, agent, admin;
beforeEach(async () => {
  await cleanDatabase();
  donor = await createUser();
  agent = await signIn(app, donor);
  admin = await signIn(app, await createUser({ role: 'admin' }));
});
afterAll(() => db.close());
const offer = (screening = answers) =>
  agent.post('/api/v1/blood-donations').set(CSRF).send({ screening });
async function invite() {
  const r = await admin
    .post('/api/v1/calls/blood')
    .set(CSRF)
    .send({
      blood_type_id: 8,
      units_needed: 2,
      hospital_name: 'Screening Test Hospital'
    });
  expect(r.status).toBe(201);
  const response = await admin
    .post('/api/v1/blood-requests/' + r.body.data.id + '/invitations')
    .set(CSRF)
    .send({ donor_id: donor.id });
  expect(response.status).toBe(201);
  return response.body.data.id;
}
test('Swagger cannot submit an offer with no screening', async () => {
  const r = await agent.post('/api/v1/blood-donations').set(CSRF).send({});
  expect(r.status).toBe(400);
  expect(await db.query('SELECT id FROM blood_donations')).toHaveLength(0);
});
test.each([
  null,
  {},
  [],
  true,
  { ...answers, age: undefined },
  { ...answers, weight: true },
  { ...answers, travel: 'maybe' },
  { ...answers, status: 'ready' }
])('incomplete or manipulated answers are rejected: %j', async (screening) => {
  expect((await offer(screening)).status).toBe(400);
});
test.each([{ well: 'no' }, { recent_donation: 'yes' }])(
  'wait answers cannot create an offer: %j',
  async (change) => {
    expect((await offer({ ...answers, ...change })).status).toBe(409);
    expect(await db.query('SELECT id FROM blood_donations')).toHaveLength(0);
  }
);
test('the server computes ready itself and stores no individual health answers', async () => {
  const r = await offer();
  expect(r.status).toBe(201);
  expect(r.body.data.screening).toMatchObject({
    status: 'ready',
    staff_review_required: false
  });
  expect(r.body.data.screening.checked_at).toBeTruthy();
  const [row] = await db.query('SELECT * FROM blood_donations WHERE id=?', [
    r.body.data.id
  ]);
  for (const key of Object.keys(answers)) expect(Object.hasOwn(row, key)).toBe(false);
  expect(JSON.stringify(r.body)).not.toContain('medication');
});
test('review flags may create offers but cannot bypass staff clearance at collection', async () => {
  const r = await offer({ ...answers, medication: 'yes' });
  expect(r.status).toBe(201);
  const id = r.body.data.id;
  expect(r.body.data.screening).toMatchObject({
    status: 'review',
    staff_review_required: true
  });
  expect(
    (await admin.patch('/api/v1/blood-donations/' + id + '/accept').set(CSRF)).status
  ).toBe(200);
  for (const body of [{}, { screening_reviewed: false }])
    expect(
      (
        await admin
          .patch('/api/v1/blood-donations/' + id + '/confirm')
          .set(CSRF)
          .send(body)
      ).status
    ).toBe(409);
  expect(
    (
      await admin
        .patch('/api/v1/blood-donations/' + id + '/confirm')
        .set(CSRF)
        .send({ screening_reviewed: 'true' })
    ).status
  ).toBe(400);
  const done = await admin
    .patch('/api/v1/blood-donations/' + id + '/confirm')
    .set(CSRF)
    .send({ screening_reviewed: true });
  expect(done.status).toBe(200);
  expect(done.body.data.status).toBe('completed');
  const [row] = await db.query(
    'SELECT reviewed_by,reviewed_at FROM blood_donations WHERE id=?',
    [id]
  );
  expect(row.reviewed_by).toBeTruthy();
  expect(row.reviewed_at).toBeTruthy();
});
test('older accepted records with no pre-check also need explicit staff clearance', async () => {
  const { insertId: id } = await db.query(
    "INSERT INTO blood_donations(donor_id,status) VALUES (?,'accepted')",
    [donor.id]
  );
  expect(
    (
      await admin
        .patch('/api/v1/blood-donations/' + id + '/confirm')
        .set(CSRF)
        .send({})
    ).status
  ).toBe(409);
  expect(
    (
      await admin
        .patch('/api/v1/blood-donations/' + id + '/confirm')
        .set(CSRF)
        .send({ screening_reviewed: true })
    ).status
  ).toBe(200);
});
test('invitation acceptance needs fresh answers but decline does not', async () => {
  const id = await invite();
  const route = '/api/v1/blood-donations/' + id + '/respond';
  expect((await agent.patch(route).set(CSRF).send({ accept: true })).status).toBe(400);
  expect(
    (
      await agent
        .patch(route)
        .set(CSRF)
        .send({ accept: true, screening: { ...answers, well: 'no' } })
    ).status
  ).toBe(409);
  expect((await agent.patch(route).set(CSRF).send({ accept: false })).status).toBe(200);
});
test('accepting an invitation stores a computed review flag', async () => {
  const id = await invite();
  const r = await agent
    .patch('/api/v1/blood-donations/' + id + '/respond')
    .set(CSRF)
    .send({ accept: true, screening: { ...answers, travel: 'unsure' } });
  expect(r.status).toBe(200);
  expect(r.body.data.screening.status).toBe('review');
});
test('each reoffer requires new answers and replaces the previous outcome', async () => {
  const id = await invite();
  const inviteRow = (
    await agent
      .patch('/api/v1/blood-donations/' + id + '/respond')
      .set(CSRF)
      .send({ accept: true, screening: answers })
  ).body.data;
  await agent.patch('/api/v1/blood-donations/' + id + '/withdraw').set(CSRF);
  const request_id = inviteRow.request.id;
  expect(
    (await agent.post('/api/v1/blood-donations').set(CSRF).send({ request_id })).status
  ).toBe(400);
  const r = await agent
    .post('/api/v1/blood-donations')
    .set(CSRF)
    .send({ request_id, screening: { ...answers, tattoo: 'yes' } });
  expect(r.status).toBe(201);
  expect(r.body.data.id).toBe(id);
  expect(r.body.data.screening.status).toBe('review');
});
test('all 2187 complete answer combinations have matching client/server outcomes', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const src = fs
    .readFileSync(path.join(__dirname, '../../frontend/Scripts/donorMilestones.js'))
    .toString('base64');
  const script = `const m=await import('data:text/javascript;base64,${src}');const keys=m.SCREENING_QUESTIONS.map(q=>q.name);const rows=[];for(let n=0;n<2187;n++){let x=n;const a={};for(const key of keys){a[key]=['yes','no','unsure'][x%3];x=Math.floor(x/3);}rows.push([a,m.assessDonorScreening(a,{eligible:true}).status]);}process.stdout.write(JSON.stringify(rows));`;
  const rows = JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
      maxBuffer: 5 * 1024 * 1024
    })
  );
  for (const [a, status] of rows) {
    if (status === 'wait') expect(() => assessScreening(a)).toThrow();
    else expect(assessScreening(a)).toBe(status);
  }
});
