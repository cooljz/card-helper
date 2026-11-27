'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../scripts/card-rules.js');

test('computeLuhnCheckDigit & isValidLuhn work accurately on 16-digit cards', () => {
  const prefix15 = '223300014513142';
  const check = Rules.computeLuhnCheckDigit(prefix15);
  const full = prefix15 + check;
  assert.equal(full.length, 16);
  assert.equal(Rules.isValidLuhn(full), true);

  // Flipping the last digit by +1 mod 10 must fail Luhn
  const wrongCheck = String((Number(check) + 1) % 10);
  assert.equal(Rules.isValidLuhn(prefix15 + wrongCheck), false);
});

test('findConsecutiveIdentical detects 3+ identical consecutive digits but allows pairs', () => {
  assert.deepEqual(Rules.findConsecutiveIdentical('223300', 3), []);
  assert.deepEqual(Rules.findConsecutiveIdentical('112233', 3), []);

  const triple = Rules.findConsecutiveIdentical('128889', 3);
  assert.equal(triple.length, 1);
  assert.equal(triple[0].segment, '888');

  const quad = Rules.findConsecutiveIdentical('000012', 3);
  assert.equal(quad.length, 1);
  assert.equal(quad[0].length, 4);
});

test('findSequentialRuns detects ascending and descending straights', () => {
  assert.deepEqual(Rules.findSequentialRuns('223300', 3), []);
  assert.deepEqual(Rules.findSequentialRuns('124578', 3), []);

  const asc = Rules.findSequentialRuns('912340', 3);
  assert.equal(asc.length, 1);
  assert.equal(asc[0].direction, 'asc');
  assert.equal(asc[0].segment, '1234');

  const desc = Rules.findSequentialRuns('543210', 3);
  assert.equal(desc.length, 1);
  assert.equal(desc[0].direction, 'desc');
  assert.equal(desc[0].segment, '543210');
});

test('tail6 mode yields exactly 10 Luhn-valid cards out of 100 system combinations', () => {
  const res = Rules.generateCandidates({
    mode: 'tail6',
    region: '01',
    tail: '520314',
  });

  assert.equal(res.ok, true);
  assert.equal(res.totalEnumerated, 100);
  assert.equal(res.luhnMatchCount, 10);
  assert.equal(res.candidates.length, 10);
  for (const c of res.candidates) {
    assert.equal(c.validLuhn, true);
    assert.equal(c.validBin, true);
    assert.equal(c.cardNumber.startsWith('22330001'), true);
    assert.equal(c.cardNumber.endsWith('520314'), true);
  }
});

test('default tail-only ruleScope allows triple digits in system-assigned segment', () => {
  // System-assigned digits (9-11) contain '555', while custom tail (12-16) '52031' + check is clean
  const prefix15 = '223300015555203';
  const card16 = prefix15 + Rules.computeLuhnCheckDigit(prefix15);
  const tailOnlyRes = Rules.evaluateCard(card16, { customStartIndex: 11 });
  assert.equal(tailOnlyRes.validLuhn, true);
  assert.equal(tailOnlyRes.passedRules, true);
});

test('strict tail-and-assigned scope catches 3 consecutive identical digits across boundary', () => {
  // Tail starts with '5' (520314), so when assigned digits (9-10) = '55', digits 9-11 form '555'.
  const res = Rules.generateCandidates({
    mode: 'tail6',
    region: '01',
    tail: '520314',
    rules: {
      ruleScope: 'tail-and-assigned',
      forbidConsecutiveIdentical: true,
      forbidSequential: false,
    },
  });

  assert.equal(res.ok, true);
  const candidateWith55 = res.candidates.find((c) => c.segments.assigned === '55');
  if (candidateWith55) {
    assert.equal(candidateWith55.passedRules, false);
    assert.equal(
      candidateWith55.violations.some((v) => v.type === 'consecutive_identical' && v.segment === '555'),
      true
    );
  }

  // Test explicitly via evaluateCard
  const prefix15 = '223300015552031';
  const card16 = prefix15 + Rules.computeLuhnCheckDigit(prefix15);
  const evalRes = Rules.evaluateCard(card16, {
    customStartIndex: 10,
    rules: { ruleScope: 'tail-and-assigned', forbidConsecutiveIdentical: true, forbidSequential: false },
  });
  assert.equal(evalRes.validLuhn, true);
  assert.equal(evalRes.passedTailOnlyRules, true);
  assert.equal(evalRes.passedRules, false);
});

test('tail5_last mode enumerates 1000 combinations and produces 100 Luhn-valid cards', () => {
  const res = Rules.generateCandidates({
    mode: 'tail5_last',
    region: '11',
    tail: '52023',
  });
  assert.equal(res.ok, true);
  assert.equal(res.totalEnumerated, 1000);
  assert.equal(res.luhnMatchCount, 100);
  assert.equal(res.candidates.length, 100);
});

test('tail5_prefix mode enumerates 100 combinations and computes check digits', () => {
  const res = Rules.generateCandidates({
    mode: 'tail5_prefix',
    region: '31',
    tail: '52013',
  });
  assert.equal(res.ok, true);
  assert.equal(res.totalEnumerated, 100);
  assert.equal(res.luhnMatchCount, 100);
  assert.equal(res.candidates.length, 100);
  for (const c of res.candidates) {
    assert.equal(c.validLuhn, true);
    assert.equal(c.cardNumber.slice(10, 15), '52013');
    assert.equal(c.cardNumber[15], c.expectedCheckDigit);
  }
});

test('wildcard expansion works in tail6 mode', () => {
  const res = Rules.generateCandidates({
    mode: 'tail6',
    region: '01',
    tail: '520?14',
  });
  assert.equal(res.ok, true);
  assert.equal(res.wildcardCount, 1);
  assert.equal(res.totalEnumerated, 1000);
  assert.equal(res.luhnMatchCount, 100);
});

test('evaluateCard correctly reports expected check digit on invalid 16-digit card', () => {
  const validPrefix = '223300019952031';
  const expected = Rules.computeLuhnCheckDigit(validPrefix);
  const wrong = String((Number(expected) + 3) % 10);
  const res = Rules.evaluateCard(validPrefix + wrong);

  assert.equal(res.validFormat, true);
  assert.equal(res.validBin, true);
  assert.equal(res.validLuhn, false);
  assert.equal(res.expectedCheckDigit, expected);
  assert.equal(res.actualCheckDigit, wrong);
});

test('findMotifRuns detects ABAB, AABB, and ABCABC patterns', () => {
  const abab = Rules.findMotifRuns('00010101');
  assert.equal(abab.some((m) => m.kind === 'ABAB' && m.segment === '010101'), true);

  const aabb = Rules.findMotifRuns('46667766');
  assert.equal(aabb.some((m) => m.kind === 'AABB' && m.segment.includes('7766')), true);

  const abcabc = Rules.findMotifRuns('12520520');
  assert.equal(abcabc.some((m) => m.kind === 'ABCABC' && m.segment === '520520'), true);
});

test('findPalindromes detects symmetric segments with variety', () => {
  const pals = Rules.findPalindromes('12766734', 4).filter((p) => p.hasVariety);
  assert.equal(pals.length >= 1, true);
  assert.equal(pals[0].segment, '7667');
});

test('recommendStrategies Scenario B: 0/1 geek combo surfaces 001010, 010101, and 5-digit 00101', () => {
  const res = Rules.recommendStrategies({
    region: '01',
    preferredDigits: ['0', '1'],
    patterns: {
      density: true,
      identical: true,
      identicalLen: 4,
      motif: true,
      motifType: 'ABAB',
    },
    limit: 10,
  });

  assert.equal(res.ok, true);
  const top6Tails = res.tail6.map((s) => s.tail);
  assert.equal(top6Tails.includes('001010'), true);
  assert.equal(top6Tails.includes('010101'), true);

  const s001010 = res.tail6.find((s) => s.tail === '001010');
  assert.equal(s001010.bestCard.cardNumber, '2233000100001010');
  assert.equal(s001010.stats.quadCount >= 1, true);
  assert.equal(s001010.stats.motifHitCount, 10);

  const top5Tails = res.tail5.map((s) => s.tail);
  assert.equal(top5Tails.includes('00101'), true);
});

test('recommendStrategies Scenario A: 6/7 lucky identical surfaces 776676 and 5-digit 66776', () => {
  const res = Rules.recommendStrategies({
    region: '01',
    preferredDigits: ['6', '7'],
    patterns: {
      density: true,
      identical: true,
      identicalLen: 4,
    },
    limit: 10,
  });

  assert.equal(res.ok, true);
  const s776676 = res.tail6.find((s) => s.tail === '776676');
  assert.ok(s776676, '776676 should be recommended');
  assert.equal(s776676.bestCard.cardNumber, '2233000177776676');

  const s66776 = res.tail5.find((s) => s.tail === '66776');
  assert.ok(s66776, '66776 should be recommended');
  assert.equal(s66776.stats.tripleCount, 13);
  assert.equal(s66776.stats.quadCount, 1);
});

test('recommendStrategies Scenario C: cross-boundary straight under strict 3-seq rule', () => {
  const res = Rules.recommendStrategies({
    region: '01',
    preferredDigits: [],
    patterns: {
      sequential: true,
    },
    rules: {
      forbidSequential: true,
      minSequentialRun: 3,
      ruleScope: 'tail-only',
    },
    limit: 15,
  });

  assert.equal(res.ok, true);
  assert.equal(res.tail6.length > 0, true);
  assert.equal(res.tail6[0].bestCard.analysis.maxSequentialLen >= 4, true);
});

test('recommendStrategies labels 5-in-a-row as 五连 and tracks pentaCount', () => {
  const res = Rules.recommendStrategies({
    region: '64',
    preferredDigits: ['6', '8'],
    patterns: {
      density: true,
      identical: true,
      identicalLen: 4,
    },
    limit: 10,
  });

  assert.equal(res.ok, true);
  const s66866 = res.tail5.find((s) => s.tail === '66866');
  assert.ok(s66866, '66866 should be recommended in region 64');
  assert.equal(s66866.bestCard.analysis.maxIdenticalLen, 5);
  assert.equal(s66866.highlights.includes('五连 66666'), true);
  assert.equal(s66866.highlights.some((h) => h.startsWith('四连')), false);
  assert.equal(s66866.stats.pentaCount, 1);
  assert.equal(s66866.stats.quadCount, 1);
});

test('recommendStrategies Scenario D: required substring 520 + preferred 7 + identical', () => {
  const res = Rules.recommendStrategies({
    region: '01',
    preferredDigits: ['7'],
    requiredSubstring: '520',
    patterns: {
      density: true,
      identical: true,
      identicalLen: 4,
      substring: true,
    },
    limit: 10,
  });

  assert.equal(res.ok, true);
  const s775207 = res.tail6.find((s) => s.tail === '775207');
  assert.ok(s775207, '775207 should be recommended');
  assert.equal(s775207.bestCard.cardNumber, '2233000177775207');
});
