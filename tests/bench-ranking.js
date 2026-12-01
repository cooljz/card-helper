// Manual benchmark: node tests/bench-ranking.js
'use strict';

const Ranking = require('../scripts/ranking.js');
const { scenarios } = require('../docs/tasks/fixtures/ranking.json');

const heavy = {
  id: 'heavy',
  name: '重负载',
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
};

for (const scenario of scenarios.filter((s) => ['S1', 'S2', 'S7', 'S8'].includes(s.id)).concat(heavy)) {
  const job = Ranking.createJob({
    region: scenario.region,
    preferences: scenario.preferences,
    excluded: scenario.excluded,
    rules: { forbidSequential: false, minSequentialRun: 4 },
  });
  let started = process.hrtime.bigint();
  job.step(job.total);
  const compute = Number(process.hrtime.bigint() - started) / 1e6;
  started = process.hrtime.bigint();
  job.results(20);
  const results = Number(process.hrtime.bigint() - started) / 1e6;
  console.log(`${scenario.id}\t计算 ${compute.toFixed(0)} ms\tresults(20) ${results.toFixed(1)} ms\t${scenario.name}`);
}
