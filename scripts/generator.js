(function (root, factory) {
  const Scoring =
    typeof module === 'object' && module.exports ? require('./scoring.js') : root.BocScoring;
  const api = factory(Scoring);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BocGenerator = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Scoring) {
  'use strict';

  const DEBOUNCE_MS = 500;

  const IDENTICAL_TEXT = {
    3: '三连及以上',
    4: '四连及以上',
    5: '五连及以上',
  };

  function hasAnyPreference(p) {
    if (!p) return false;
    return Boolean(
      (p.digits && p.digits.length > 0) ||
        p.singleRepeat ||
        p.straight ||
        p.palindrome ||
        (p.identical !== null && p.identical !== undefined) ||
        p.template ||
        (p.substring && p.substring.length > 0)
    );
  }

  function prepareRows(candidates, options = {}) {
    const p = options.preferences || {};
    const excluded = Array.isArray(options.excluded) ? options.excluded : [];
    const hideNonCompliant = Boolean(options.hideNonCompliant);
    const hideExcluded = Boolean(options.hideExcluded);

    const scored = hasAnyPreference(p);
    let degreeCount = 0;
    let hiddenByRules = 0;
    let hiddenByExcluded = 0;

    const annotated = [];
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const sc = Scoring.scoreCard(candidate.cardNumber, p, excluded);
      if (i === 0) degreeCount = sc.degreeCount;

      const byRule = hideNonCompliant && !candidate.passedRules;
      const byExcl = hideExcluded && sc.excludedFound.length > 0;
      if (byRule) hiddenByRules += 1;
      if (byExcl) hiddenByExcluded += 1;
      if (byRule || byExcl) continue;

      annotated.push({
        index: i,
        row: {
          candidate,
          excludedFound: sc.excludedFound,
          score: scored ? sc : null,
        },
      });
    }

    annotated.sort((a, b) => {
      const aExcl = a.row.excludedFound.length > 0 ? 1 : 0;
      const bExcl = b.row.excludedFound.length > 0 ? 1 : 0;
      if (aExcl !== bExcl) return aExcl - bExcl;
      if (aExcl === 0 && scored) {
        const diff = b.row.score.key - a.row.score.key;
        if (diff !== 0) return diff;
      }
      return a.index - b.index;
    });

    return {
      rows: annotated.map((x) => x.row),
      degreeCount,
      scored,
      hiddenByRules,
      hiddenByExcluded,
    };
  }

  function summarizePreferences(preferences) {
    if (!preferences) return '';
    const parts = [];
    if (Array.isArray(preferences.digits) && preferences.digits.length > 0) {
      parts.push(`偏好数字 ${preferences.digits.join('、')}`);
    }
    if (preferences.singleRepeat) {
      parts.push('单项重复');
    }
    if (preferences.identical && IDENTICAL_TEXT[preferences.identical]) {
      parts.push(IDENTICAL_TEXT[preferences.identical]);
    }
    if (preferences.template) {
      parts.push(preferences.template);
    }
    if (preferences.straight) {
      parts.push('顺子');
    }
    if (preferences.palindrome) {
      parts.push('对称回文');
    }
    if (preferences.substring) {
      parts.push(`必含 ${preferences.substring}`);
    }
    return parts.join(' · ');
  }

  function csvCell(val) {
    return `"${String(val).replace(/"/g, '""')}"`;
  }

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
    const lines = [header.join(',')];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const c = r.candidate;
      const status = c.passedRules ? '合规推荐' : '规则拦截';
      const noteParts = c.violations.map((v) => v.message);
      if (r.excludedFound.length > 0) {
        noteParts.push(`含排除数字 ${r.excludedFound.join('、')}`);
      }
      const note = noteParts.join('；');
      const scoreText = r.score ? Scoring.formatScore(r.score, degreeCount) : '';

      lines.push(
        [
          i + 1,
          csvCell(c.cardNumber),
          csvCell(c.formattedCard),
          csvCell(c.segments.region),
          csvCell(c.segments.assigned),
          csvCell(c.segments.customTail),
          c.actualCheckDigit,
          status,
          csvCell(note),
          csvCell(scoreText),
        ].join(',')
      );
    }

    return lines.join('\n');
  }

  function normalizeTail(value) {
    return String(value || '')
      .replace(/[\s-]+/g, '')
      .replace(/\*/g, '?');
  }

  function createTailController({
    setTimeout,
    clearTimeout,
    delayMs = DEBOUNCE_MS,
    validate,
    onCommit,
    onPending,
  }) {
    let timer = null;

    function cancelTimer() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    }

    function input(value) {
      cancelTimer();
      const v = normalizeTail(value);
      if (v.length < 5) {
        if (onPending) onPending(v, 'short');
        return;
      }
      if (onPending) onPending(v, 'waiting');
      timer = setTimeout(() => {
        timer = null;
        if (validate && validate(v)) {
          if (onCommit) onCommit(v);
        } else {
          if (onPending) onPending(v, 'invalid');
        }
      }, delayMs);
    }

    function set(value) {
      cancelTimer();
      const v = normalizeTail(value);
      if (onCommit) onCommit(v);
    }

    function clear() {
      cancelTimer();
      if (onPending) onPending('', 'short');
    }

    return { input, set, clear };
  }

  return {
    DEBOUNCE_MS,
    prepareRows,
    summarizePreferences,
    buildCsv,
    createTailController,
  };
});
