'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// Run the same pure rules the browser imports, without needing a browser or a DOM.
let results;
beforeAll(() => {
  const source = fs.readFileSync(
    path.join(__dirname, '../../frontend/Scripts/donorMilestones.js')
  );
  const url = 'data:text/javascript;base64,' + source.toString('base64');
  const script = `
    const m = await import(${JSON.stringify(url)});
    const safe = Object.fromEntries(m.SCREENING_QUESTIONS.map(q => [q.name, q.safe]));
    const interval = {eligible:true,next_eligible_date:'2027-01-01'};
    const screen = (answers, period=interval) => m.assessDonorScreening({...safe,...answers},period);
    const cases = {};
    for(const q of m.SCREENING_QUESTIONS) cases[q.name] = screen({[q.name]:'unsure'});
    const invalid = [];
    for(const [answers,period] of [[{},interval],[safe,null],[{...safe,weight:'invalid'},interval]]) {
      try { m.assessDonorScreening(answers,period); invalid.push(false); } catch { invalid.push(true); }
    }
    process.stdout.write(JSON.stringify({
      levels: [0,1,4,5,9,10,15].map(n=>m.donorMilestone(n)),
      ready:screen({}), medication:screen({medication:'yes'}), travel:screen({travel:'yes'}),
      tattoo:screen({tattoo:'yes'}), weight:screen({weight:'no'}), age:screen({age:'no'}),
      sick:screen({well:'no'}), outside:screen({recent_donation:'yes'}),
      cooldown:screen({}, {eligible:false,next_eligible_date:'2027-02-26'}),
      combined:screen({well:'no',medication:'yes'}), cases, invalid
    }));`;
  results = JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8'
    })
  );
});

test.each([
  [0, null],
  [1, 'First Drop'],
  [4, 'First Drop'],
  [5, 'Life Saver'],
  [9, 'Life Saver'],
  [10, 'Hero'],
  [15, 'Hero']
])('%i completed donations earns the correct current badge', (count, current) => {
  const level = results.levels.find((l) => l.count === count);
  expect(level.current?.name ?? null).toBe(current);
  expect(Object.keys(level).sort()).toEqual(['count', 'current']);
});

test('clear answers lead to screening, not medical clearance', () => {
  expect(results.ready).toMatchObject({
    status: 'ready',
    title: 'Ready for donor screening',
    reasons: []
  });
});
test.each(['medication', 'travel', 'tattoo', 'weight', 'age'])(
  '%s needs staff review, not an invented deferral duration',
  (key) => {
    expect(results[key].status).toBe('review');
    expect(results[key].reasons.length).toBeGreaterThan(0);
  }
);
test.each(['age', 'weight', 'well', 'recent_donation', 'travel', 'tattoo', 'medication'])(
  'uncertain %s answers need review',
  (key) => {
    expect(results.cases[key].status).toBe('review');
  }
);
test.each(['sick', 'outside', 'cooldown'])('%s produces a wait result', (key) => {
  expect(results[key].status).toBe('wait');
});
test('a wait result retains other reasons to contact staff', () => {
  expect(results.combined.status).toBe('wait');
  expect(results.combined.reasons).toHaveLength(2);
  expect(results.medication.reasons[0]).toContain('Do not stop prescribed medication');
  expect(results.cooldown.reasons[0]).toContain('2027-02-26');
});
test('incomplete answers and unavailable interval data cannot issue a clear result', () => {
  expect(results.invalid).toEqual([true, true, true]);
});
