'use strict';

const Ranking = require('../scripts/ranking.js');
const rankingFixture = require('../docs/tasks/fixtures/ranking.json');

const cases = [
  ...['S1', 'S2', 'S7', 'S8'].map((id) => {
    const s = rankingFixture.scenarios.find((x) => x.id === id);
    return { name: `${s.id} (${s.name})`, region: s.region, preferences: s.preferences, excluded: s.excluded };
  }),
  {
    name: 'Heavy (9 digits + singleRepeat + straight + palindrome + identical4 + ABAB)',
    region: '01',
    preferences: {
      digits: ['0', '1', '2', '3', '5', '6', '7', '8', '9'],
      singleRepeat: true,
      straight: true,
      palindrome: true,
      identical: 4,
      template: 'ABAB',
      substring: '',
    },
    excluded: [],
  },
];

for (const c of cases) {
  const t0 = Date.now();
  const job = Ranking.createJob(c);
  job.step(job.total);
  const computeMs = Date.now() - t0;

  const t1 = Date.now();
  const res = job.results(20);
  const resultsMs = Date.now() - t1;

  console.log(
    `${c.name}: compute=${computeMs}ms, results(20)=${resultsMs}ms, total6=${res.tail6.total}, total5=${res.tail5best.total}`
  );
}
