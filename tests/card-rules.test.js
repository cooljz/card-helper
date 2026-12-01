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

test('DEFAULT_RULES matches SPEC 2.2 defaults without ruleScope or forbidConsecutiveIdentical', () => {
  assert.deepEqual(Rules.DEFAULT_RULES, {
    forbidSequential: false,
    minSequentialRun: 4,
    forbidDigit4: false,
  });
  assert.equal('ruleScope' in Rules.DEFAULT_RULES, false);
  assert.equal('forbidConsecutiveIdentical' in Rules.DEFAULT_RULES, false);
});

test('checkSegmentRules enforces 3-identical-digit rule unconditionally and allows straights by default', () => {
  assert.equal(Rules.checkSegmentRules('000123', { forbidConsecutiveIdentical: false }).passed, false);
  assert.equal(Rules.checkSegmentRules('123456').passed, true);
  assert.equal(Rules.checkSegmentRules('123456', { forbidSequential: true, minSequentialRun: 4 }).passed, false);
});

test('generateCandidates counts compliant cards using tail-only fixed 3-identical rule', () => {
  const okRes = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '123456' });
  assert.equal(okRes.compliantCount, 10);

  const failRes = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '000123' });
  assert.equal(failRes.compliantCount, 0);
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

test('card-rules number facts: 776676, 66776, 001010, 010101, 00101, 775207 in region 01', () => {
  const g776676 = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '776676' });
  assert.equal(g776676.candidates.length, 10);
  assert.equal(g776676.candidates.some((c) => c.cardNumber === '2233000177776676'), true);

  const g66776 = Rules.generateCandidates({ mode: 'tail5_last', region: '01', tail: '66776' });
  assert.equal(g66776.candidates.length, 100);
  const triple66776 = g66776.candidates.filter(
    (c) => Rules.findConsecutiveIdentical(c.cardNumber.slice(8), 3).length > 0
  );
  assert.equal(triple66776.length, 13);
  const quad66776 = g66776.candidates.filter(
    (c) => Rules.findConsecutiveIdentical(c.cardNumber.slice(8), 4).length > 0
  );
  assert.equal(quad66776.length, 1);
  assert.equal(quad66776[0].cardNumber, '2233000146666776');

  const g001010 = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '001010' });
  assert.equal(g001010.candidates.length, 10);
  assert.equal(
    g001010.candidates.every((c) => {
      const s = c.cardNumber.slice(8);
      return s.includes('0101') || s.includes('1010');
    }),
    true
  );
  assert.equal(
    g001010.candidates.filter((c) => Rules.findConsecutiveIdentical(c.cardNumber.slice(8), 4).length > 0).length,
    1
  );

  const g010101 = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '010101' });
  assert.equal(g010101.candidates.length, 10);
  assert.equal(g010101.candidates.every((c) => c.cardNumber.slice(8).includes('010101')), true);

  const g00101 = Rules.generateCandidates({ mode: 'tail5_last', region: '01', tail: '00101' });
  assert.equal(g00101.candidates.length, 100);
  assert.equal(g00101.candidates.every((c) => c.cardNumber.slice(8).includes('0101')), true);
  assert.equal(
    g00101.candidates.filter((c) => Rules.findConsecutiveIdentical(c.cardNumber.slice(8), 3).length > 0).length,
    12
  );
  assert.equal(
    g00101.candidates.filter((c) => Rules.findConsecutiveIdentical(c.cardNumber.slice(8), 4).length > 0).length,
    1
  );
  assert.equal(
    g00101.candidates.filter((c) => /^[01]{8}$/.test(c.cardNumber.slice(8))).length,
    2
  );

  const g775207 = Rules.generateCandidates({ mode: 'tail6', region: '01', tail: '775207' });
  assert.equal(g775207.candidates.some((c) => c.cardNumber === '2233000177775207'), true);
});
