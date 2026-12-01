(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BocCardRules = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BIN_PREFIX = '223300';
  const CARD_LENGTH = 16;

  const DEFAULT_RULES = {
    forbidSequential: false,
    minSequentialRun: 4,
    forbidDigit4: false,
  };

  // BOC rejects 3+ identical consecutive digits in the custom tail; not configurable.
  const MIN_IDENTICAL_RUN = 3;

  // Common reference region codes (note: BOC's internal 2-digit region code
  // depends on the issuing branch/province in the 2233 Mastercard series).
  const REGION_PRESETS = [
    { code: '01', label: '01（常见参考：北京）' },
    { code: '02', label: '02（常见参考：天津）' },
    { code: '03', label: '03（常见参考：河北）' },
    { code: '11', label: '11（常见参考：北京部分号段）' },
    { code: '20', label: '20（常见参考：重庆/天津部分号段）' },
    { code: '23', label: '23（常见参考：重庆部分号段）' },
    { code: '30', label: '30（常见参考：上海参考）' },
    { code: '31', label: '31（常见参考：上海/重庆部分号段）' },
    { code: '40', label: '40（常见参考：广东参考）' },
    { code: '62', label: '62（常见参考：部分分行参考）' },
  ];

  function sanitizeDigits(value) {
    return String(value || '').replace(/[\s-]+/g, '');
  }

  /**
   * Computes the 16th Luhn check digit for a 15-digit numeric prefix.
   * @param {string} prefix15
   * @returns {string} Single digit '0'-'9'
   */
  function computeLuhnCheckDigit(prefix15) {
    const clean = sanitizeDigits(prefix15);
    if (!/^\d{15}$/.test(clean)) {
      throw new Error('computeLuhnCheckDigit requires exactly 15 digits');
    }

    let sum = 0;
    // Rightmost digit of prefix15 (index 14) is 2nd from right in full 16-digit card -> doubled.
    for (let i = 14; i >= 0; i--) {
      let digit = Number(clean[i]);
      if ((14 - i) % 2 === 0) {
        digit *= 2;
        if (digit > 9) {
          digit -= 9;
        }
      }
      sum += digit;
    }

    return String((10 - (sum % 10)) % 10);
  }

  /**
   * Checks whether a 16-digit card number satisfies the Luhn (MOD 10) algorithm.
   * @param {string} card16
   * @returns {boolean}
   */
  function isValidLuhn(card16) {
    const clean = sanitizeDigits(card16);
    if (!/^\d{16}$/.test(clean)) {
      return false;
    }
    return clean[15] === computeLuhnCheckDigit(clean.slice(0, 15));
  }

  /**
   * Finds consecutive identical digit runs of length >= minRun (e.g., 000, 888).
   * @param {string} digits
   * @param {number} [minRun=3]
   */
  function findConsecutiveIdentical(digits, minRun = 3) {
    const str = String(digits || '');
    const matches = [];
    if (str.length < minRun) return matches;

    let runStart = 0;
    for (let i = 1; i <= str.length; i++) {
      if (i === str.length || str[i] !== str[runStart]) {
        const len = i - runStart;
        if (len >= minRun && /^\d+$/.test(str.slice(runStart, i))) {
          matches.push({
            digit: str[runStart],
            start: runStart,
            length: len,
            segment: str.slice(runStart, i),
          });
        }
        runStart = i;
      }
    }
    return matches;
  }

  /**
   * Finds strictly ascending (+1) or descending (-1) consecutive digit runs of length >= minRun.
   * @param {string} digits
   * @param {number} [minRun=3]
   */
  function findSequentialRuns(digits, minRun = 3) {
    const str = String(digits || '');
    const matches = [];
    if (str.length < minRun) return matches;

    let i = 0;
    while (i < str.length - 1) {
      if (!/\d/.test(str[i]) || !/\d/.test(str[i + 1])) {
        i += 1;
        continue;
      }
      const diff = Number(str[i + 1]) - Number(str[i]);
      if (diff !== 1 && diff !== -1) {
        i += 1;
        continue;
      }

      let end = i + 1;
      while (
        end + 1 < str.length &&
        /\d/.test(str[end + 1]) &&
        Number(str[end + 1]) - Number(str[end]) === diff
      ) {
        end += 1;
      }

      const len = end - i + 1;
      if (len >= minRun) {
        matches.push({
          direction: diff === 1 ? 'asc' : 'desc',
          start: i,
          length: len,
          segment: str.slice(i, end + 1),
        });
      }
      i = end;
    }

    return matches;
  }

  /**
   * Evaluates BOC custom number rules on a given digit slice.
   * @param {string} segment
   * @param {object} [rules]
   */
  function checkSegmentRules(segment, rules = {}) {
    const cfg = Object.assign({}, DEFAULT_RULES, rules);
    const violations = [];

    findConsecutiveIdentical(segment, MIN_IDENTICAL_RUN).forEach((m) => {
      violations.push({
        type: 'consecutive_identical',
        segment: m.segment,
        message: `包含连续 ${m.length} 个相同数字「${m.segment}」（不允许 ${MIN_IDENTICAL_RUN} 位及以上连续相同数字）`,
      });
    });

    if (cfg.forbidSequential) {
      const sequential = findSequentialRuns(segment, cfg.minSequentialRun);
      sequential.forEach((m) => {
        const dirText = m.direction === 'asc' ? '递增顺子' : '递减倒顺';
        violations.push({
          type: 'sequential',
          segment: m.segment,
          message: `包含 ${m.length} 位${dirText}「${m.segment}」（不允许 ${cfg.minSequentialRun} 位及以上连续顺子）`,
        });
      });
    }

    if (cfg.forbidDigit4 && segment.includes('4')) {
      violations.push({
        type: 'forbid_4',
        segment: '4',
        message: '包含过滤数字「4」',
      });
    }

    return {
      passed: violations.length === 0,
      violations,
    };
  }

  /**
   * Evaluates a complete 16-digit card number against structure, Luhn, and BOC rules.
   * @param {string} card16
   * @param {object} [options]
   * @param {number} [options.customStartIndex=10] 0-based index where user custom tail begins (10 for 6-digit tail, 11 for 5-digit tail)
   * @param {object} [options.rules]
   */
  function evaluateCard(card16, options = {}) {
    const clean = sanitizeDigits(card16);
    const customStartIndex =
      typeof options.customStartIndex === 'number' ? options.customStartIndex : 10;
    const cfg = Object.assign({}, DEFAULT_RULES, options.rules);

    if (!/^\d{16}$/.test(clean)) {
      return {
        validFormat: false,
        validBin: false,
        validLuhn: false,
        passedRules: false,
        cardNumber: clean,
        expectedCheckDigit: null,
        actualCheckDigit: null,
        violations: [
          {
            type: 'format',
            message: `卡号必须为 16 位纯数字（当前 ${clean.length} 位）`,
          },
        ],
      };
    }

    const bin = clean.slice(0, 6);
    const region = clean.slice(6, 8);
    const assigned = clean.slice(8, customStartIndex);
    const customTail = clean.slice(customStartIndex, 16);
    const expectedCheckDigit = computeLuhnCheckDigit(clean.slice(0, 15));
    const actualCheckDigit = clean[15];
    const validLuhn = actualCheckDigit === expectedCheckDigit;
    const validBin = bin === BIN_PREFIX;

    // BOC rules only ever apply to the user-selected tail.
    const tailCheck = checkSegmentRules(customTail, cfg);

    return {
      validFormat: true,
      validBin,
      validLuhn,
      passedRules: tailCheck.passed,
      cardNumber: clean,
      formattedCard: formatCardNumber(clean),
      segments: {
        bin,
        region,
        assigned,
        customTail,
      },
      expectedCheckDigit,
      actualCheckDigit,
      violations: tailCheck.violations,
    };
  }

  function formatCardNumber(card16) {
    const clean = sanitizeDigits(card16);
    return clean.replace(/(\d{4})(?=\d)/g, '$1 ');
  }

  /**
   * Expands wildcard patterns like '12?45?' into concrete digit strings.
   * Supports digits and '?' or '*' wildcards (capped at maxWildcards to stay responsive).
   */
  function expandPattern(pattern, expectedLength, maxWildcards = 2) {
    const normalized = sanitizeDigits(pattern).replace(/\*/g, '?');
    if (normalized.length !== expectedLength) {
      return { error: `请输入恰好 ${expectedLength} 位数字（当前 ${normalized.length} 位）` };
    }
    if (!/^[0-9?]+$/.test(normalized)) {
      return { error: '只能包含数字 0–9 或通配符 ? / *' };
    }
    const wildcardCount = (normalized.match(/\?/g) || []).length;
    if (wildcardCount > maxWildcards) {
      return { error: `通配符 ?/* 最多支持 ${maxWildcards} 个，以避免组合数过多` };
    }

    let results = [''];
    for (let i = 0; i < normalized.length; i++) {
      const ch = normalized[i];
      if (ch === '?') {
        const next = [];
        for (let j = 0; j < results.length; j++) {
          for (let d = 0; d <= 9; d++) {
            next.push(results[j] + String(d));
          }
        }
        results = next;
      } else {
        for (let j = 0; j < results.length; j++) {
          results[j] += ch;
        }
      }
    }
    return { patterns: results, wildcardCount };
  }

  /**
   * Generates all possible 16-digit card numbers for the given mode, region code, and custom tail.
   * Modes:
   * - 'tail6': User specifies digits 11-16 (6 chars, supports up to 2 '?' wildcards). Enumerates digits 9-10 (00-99).
   * - 'tail5_last': User specifies digits 12-16 (5 chars, supports up to 1 '?' wildcard). Enumerates digits 9-11 (000-999).
   * - 'tail5_prefix': User specifies digits 11-15 (5 chars, supports up to 2 '?' wildcards). Enumerates digits 9-10 (00-99) and auto-calculates digit 16 (Luhn).
   */
  function generateCandidates({ mode, region, tail, rules = {} }) {
    const cleanRegion = sanitizeDigits(region);
    if (!/^\d{2}$/.test(cleanRegion)) {
      return {
        ok: false,
        error: '地区号必须为 2 位数字（00–99）',
        candidates: [],
      };
    }

    const cfg = Object.assign({}, DEFAULT_RULES, rules);
    const expectedTailLen = mode === 'tail6' ? 6 : 5;
    const maxWildcards = mode === 'tail5_last' ? 1 : 2;
    const expanded = expandPattern(tail, expectedTailLen, maxWildcards);

    if (expanded.error) {
      return {
        ok: false,
        error: expanded.error,
        candidates: [],
      };
    }

    const customStartIndex = mode === 'tail5_last' ? 11 : 10;
    const candidates = [];
    let luhnMatchCount = 0;
    let totalEnumerated = 0;

    // Check input tail rules if no wildcards are present
    let inputTailCheck = null;
    if (expanded.wildcardCount === 0) {
      inputTailCheck = checkSegmentRules(expanded.patterns[0], cfg);
    }

    for (const concreteTail of expanded.patterns) {
      if (mode === 'tail6') {
        for (let sys = 0; sys < 100; sys++) {
          totalEnumerated += 1;
          const sysStr = String(sys).padStart(2, '0');
          const card16 = BIN_PREFIX + cleanRegion + sysStr + concreteTail;
          if (isValidLuhn(card16)) {
            luhnMatchCount += 1;
            const evalResult = evaluateCard(card16, {
              customStartIndex,
              rules: cfg,
            });
            candidates.push(evalResult);
          }
        }
      } else if (mode === 'tail5_last') {
        for (let sys = 0; sys < 1000; sys++) {
          totalEnumerated += 1;
          const sysStr = String(sys).padStart(3, '0');
          const card16 = BIN_PREFIX + cleanRegion + sysStr + concreteTail;
          if (isValidLuhn(card16)) {
            luhnMatchCount += 1;
            const evalResult = evaluateCard(card16, {
              customStartIndex,
              rules: cfg,
            });
            candidates.push(evalResult);
          }
        }
      } else if (mode === 'tail5_prefix') {
        for (let sys = 0; sys < 100; sys++) {
          totalEnumerated += 1;
          const sysStr = String(sys).padStart(2, '0');
          const prefix15 = BIN_PREFIX + cleanRegion + sysStr + concreteTail;
          const checkDigit = computeLuhnCheckDigit(prefix15);
          const card16 = prefix15 + checkDigit;
          luhnMatchCount += 1;
          const evalResult = evaluateCard(card16, {
            customStartIndex,
            rules: cfg,
          });
          candidates.push(evalResult);
        }
      } else {
        return {
          ok: false,
          error: `未知计算模式：${mode}`,
          candidates: [],
        };
      }
    }

    const compliantCount = candidates.filter((c) => c.passedRules).length;
    const filteredOutCount = candidates.length - compliantCount;

    return {
      ok: true,
      mode,
      region: cleanRegion,
      wildcardCount: expanded.wildcardCount,
      inputTailCheck,
      totalEnumerated,
      luhnMatchCount,
      compliantCount,
      filteredOutCount,
      candidates,
    };
  }

  /**
   * Finds repeating motif runs (ABAB, AABB, ABCABC) in a digit string.
   * @param {string} digits
   */
  function findMotifRuns(digits) {
    const str = String(digits || '');
    const motifs = [];
    const n = str.length;

    // 1. ABAB alternating runs (length >= 4, A !== B)
    let i = 0;
    while (i < n - 3) {
      const a = str[i];
      const b = str[i + 1];
      if (/\d/.test(a) && /\d/.test(b) && a !== b && str[i + 2] === a && str[i + 3] === b) {
        let end = i + 4;
        while (end < n && str[end] === ( (end - i) % 2 === 0 ? a : b )) {
          end += 1;
        }
        motifs.push({
          kind: 'ABAB',
          start: i,
          length: end - i,
          segment: str.slice(i, end),
          unit: a + b,
        });
        i = end - 1;
      } else {
        i += 1;
      }
    }

    // 2. AABB paired runs (length >= 4, consecutive pairs of distinct digits)
    i = 0;
    while (i < n - 3) {
      if (
        /\d/.test(str[i]) &&
        str[i] === str[i + 1] &&
        /\d/.test(str[i + 2]) &&
        str[i + 2] === str[i + 3] &&
        str[i] !== str[i + 2]
      ) {
        let end = i + 4;
        while (
          end + 1 < n &&
          /\d/.test(str[end]) &&
          str[end] === str[end + 1] &&
          str[end] !== str[end - 1]
        ) {
          end += 2;
        }
        motifs.push({
          kind: 'AABB',
          start: i,
          length: end - i,
          segment: str.slice(i, end),
        });
        i = end;
      } else {
        i += 1;
      }
    }

    // 3. ABCABC 3-digit repeating runs (length >= 6, not all 3 digits identical)
    for (let start = 0; start <= n - 6; start++) {
      const unit = str.slice(start, start + 3);
      if (!/^\d{3}$/.test(unit)) continue;
      if (unit[0] === unit[1] && unit[1] === unit[2]) continue;
      if (str.slice(start + 3, start + 6) === unit) {
        let end = start + 6;
        while (end < n && str[end] === unit[(end - start) % 3]) {
          end += 1;
        }
        motifs.push({
          kind: 'ABCABC',
          start,
          length: end - start,
          segment: str.slice(start, end),
          unit,
        });
        break;
      }
    }

    return motifs;
  }

  /**
   * Finds palindromic substrings of length >= minLen in a digit string.
   * @param {string} digits
   * @param {number} [minLen=4]
   */
  function findPalindromes(digits, minLen = 4) {
    const str = String(digits || '');
    const n = str.length;
    const results = [];
    if (n < minLen) return results;

    for (let len = n; len >= minLen; len--) {
      for (let start = 0; start <= n - len; start++) {
        const sub = str.slice(start, start + len);
        let isPal = true;
        for (let l = 0, r = len - 1; l < r; l++, r--) {
          if (sub[l] !== sub[r]) {
            isPal = false;
            break;
          }
        }
        if (isPal) {
          const uniqueDigits = new Set(sub).size;
          results.push({
            start,
            length: len,
            segment: sub,
            hasVariety: uniqueDigits >= 2,
          });
        }
      }
    }
    return results;
  }

  /**
   * Analyzes aesthetic patterns on digits 9-16 (and 7-16) of a 16-digit card.
   * @param {string} card16
   * @param {object} [options]
   */
  function analyzeCardPatterns(card16, options = {}) {
    const clean = sanitizeDigits(card16);
    const seg9to16 = clean.slice(8, 16);
    const seg7to16 = clean.slice(6, 16);
    const prefSet = new Set((options.preferredDigits || []).map(String));
    const reqSub = sanitizeDigits(options.requiredSubstring || '');

    let densityCount8 = 0;
    for (let i = 0; i < seg9to16.length; i++) {
      if (prefSet.has(seg9to16[i])) densityCount8 += 1;
    }

    let densityCount10 = 0;
    for (let i = 0; i < seg7to16.length; i++) {
      if (prefSet.has(seg7to16[i])) densityCount10 += 1;
    }

    const identicalRuns = findConsecutiveIdentical(seg9to16, 3);
    const maxIdenticalLen = identicalRuns.reduce((m, r) => Math.max(m, r.length), 0);

    const motifs8 = findMotifRuns(seg9to16);
    const motifs10 = findMotifRuns(seg7to16);

    const sequentialRuns = findSequentialRuns(seg9to16, 3);
    const maxSequentialLen = sequentialRuns.reduce((m, r) => Math.max(m, r.length), 0);

    const palindromes = findPalindromes(seg9to16, 4).filter((p) => p.hasVariety);
    const maxPalindromeLen = palindromes.reduce((m, p) => Math.max(m, p.length), 0);

    const hasSubstring = reqSub.length > 0 && seg9to16.includes(reqSub);

    return {
      seg9to16,
      seg7to16,
      densityCount8,
      densityCount10,
      identicalRuns,
      maxIdenticalLen,
      motifs: motifs8,
      motifs10,
      sequentialRuns,
      maxSequentialLen,
      palindromes,
      maxPalindromeLen,
      hasSubstring,
    };
  }

  return {
    BIN_PREFIX,
    CARD_LENGTH,
    DEFAULT_RULES,
    REGION_PRESETS,
    sanitizeDigits,
    computeLuhnCheckDigit,
    isValidLuhn,
    findConsecutiveIdentical,
    findSequentialRuns,
    findMotifRuns,
    findPalindromes,
    analyzeCardPatterns,
    checkSegmentRules,
    evaluateCard,
    formatCardNumber,
    expandPattern,
    generateCandidates,
  };
});
