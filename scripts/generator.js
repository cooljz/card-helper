// Pure logic of the tail generator page (SPEC 4.8 and 10).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./scoring.js'));
  } else {
    root.BocGenerator = factory(root.BocScoring);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Scoring) {
  'use strict';

  // Shared by manual tail input and preference edits on this page.
  const DEBOUNCE_MS = 500;
  const MIN_TAIL_LENGTH = 5;
  const RUN_SUMMARY = { 3: '三连及以上', 4: '四连及以上', 5: '五连及以上' };

  function hasAnyPreference(p) {
    return Boolean(
      (p.digits && p.digits.length) ||
        p.singleRepeat ||
        p.straight ||
        p.palindrome ||
        p.identical ||
        p.template ||
        p.substring
    );
  }

  // Filters and orders candidates: scored cards first (best first), excluded cards last.
  function prepareRows(
    candidates,
    { preferences = {}, excluded = [], hideNonCompliant = false, hideExcluded = false } = {}
  ) {
    const scored = hasAnyPreference(preferences);
    const sortedExcluded = excluded.slice().sort();
    let hiddenByRules = 0;
    let hiddenByExcluded = 0;
    let degreeCount = 0;
    const rows = [];

    candidates.forEach((candidate) => {
      const window = candidate.cardNumber.slice(8);
      const excludedFound = sortedExcluded.filter((digit) => window.includes(digit));
      const blockedByRules = hideNonCompliant && !candidate.passedRules;
      const blockedByExcluded = hideExcluded && excludedFound.length > 0;
      if (blockedByRules) hiddenByRules += 1;
      if (blockedByExcluded) hiddenByExcluded += 1;
      if (blockedByRules || blockedByExcluded) return;

      const score = scored ? Scoring.scoreCard(candidate.cardNumber, preferences, excluded) : null;
      if (score) degreeCount = score.degreeCount;
      rows.push({ candidate, excludedFound, score });
    });

    // Array.prototype.sort is stable, so ties keep the original order.
    rows.sort((a, b) => {
      const aExcluded = a.excludedFound.length > 0;
      const bExcluded = b.excludedFound.length > 0;
      if (aExcluded !== bExcluded) return aExcluded ? 1 : -1;
      if (aExcluded || !scored) return 0;
      return b.score.key - a.score.key;
    });

    return { rows, degreeCount, scored, hiddenByRules, hiddenByExcluded };
  }

  function summarizePreferences(p) {
    const parts = [];
    if (p.digits && p.digits.length) parts.push(`偏好数字 ${p.digits.join('、')}`);
    if (p.singleRepeat) parts.push('单项重复');
    if (p.identical) parts.push(RUN_SUMMARY[p.identical]);
    if (p.template) parts.push(p.template);
    if (p.straight) parts.push('顺子');
    if (p.palindrome) parts.push('对称回文');
    if (p.substring) parts.push(`必含 ${p.substring}`);
    return parts.join(' · ');
  }

  const quote = (value) => `"${String(value).replace(/"/g, '""')}"`;

  function buildCsv(rows, degreeCount) {
    const header = [
      '序号',
      '完整卡号',
      '格式化卡号',
      '地区位',
      '系统派发位',
      '自选尾号',
      '校验位',
      '规则状态',
      '说明',
      '得分',
    ];
    const lines = rows.map(({ candidate, excludedFound, score }, i) => {
      const notes = candidate.violations.map((v) => v.message);
      if (excludedFound.length) notes.push(`含排除数字 ${excludedFound.join('、')}`);
      return [
        i + 1,
        quote(candidate.cardNumber),
        quote(candidate.formattedCard),
        quote(candidate.segments.region),
        quote(candidate.segments.assigned),
        quote(candidate.segments.customTail),
        candidate.actualCheckDigit,
        candidate.passedRules ? '合规推荐' : '规则拦截',
        quote(notes.join('；')),
        quote(score ? Scoring.formatScore(score, degreeCount) : ''),
      ].join(',');
    });
    return [header.join(',')].concat(lines).join('\n');
  }

  // Debounces manual typing in the tail field; buttons commit immediately.
  function createTailController({
    setTimeout,
    clearTimeout,
    delayMs = DEBOUNCE_MS,
    validate,
    onCommit,
    onPending,
  }) {
    let timer = null;
    const normalize = (value) =>
      String(value || '')
        .replace(/[\s-]+/g, '')
        .replace(/\*/g, '?');
    const cancel = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };

    return {
      input(value) {
        const v = normalize(value);
        cancel();
        if (v.length < MIN_TAIL_LENGTH) {
          onPending(v, 'short');
          return;
        }
        onPending(v, 'waiting');
        timer = setTimeout(() => {
          timer = null;
          if (validate(v)) onCommit(v);
          else onPending(v, 'invalid');
        }, delayMs);
      },
      set(value) {
        cancel();
        onCommit(normalize(value));
      },
      clear() {
        cancel();
        onPending('', 'short');
      },
    };
  }

  return { DEBOUNCE_MS, prepareRows, summarizePreferences, buildCsv, createTailController };
});
