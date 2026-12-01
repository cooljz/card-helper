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

  const MIN_IDENTICAL_RUN = 3;

  const DEFAULT_RULES = {
    forbidSequential: false,
    minSequentialRun: 4,
  };

  const REGION_PRESETS = [
    { code: '01', label: '01 北京' },
    { code: '02', label: '02 天津' },
    { code: '03', label: '03 苏州' },
    { code: '04', label: '04 辽宁' },
    { code: '05', label: '05 大连' },
    { code: '06', label: '06 吉林' },
    { code: '08', label: '08 上海' },
    { code: '14', label: '14 宁波' },
    { code: '17', label: '17 厦门' },
    { code: '20', label: '20 深圳' },
    { code: '26', label: '26 广西' },
    { code: '27', label: '27 云南' },
    { code: '28', label: '28 贵州' },
    { code: '31', label: '31 四川' },
    { code: '32', label: '32 重庆' },
    { code: '36', label: '36 陕西' },
    { code: '50', label: '50 河北' },
    { code: '53', label: '53 黑龙江' },
    { code: '60', label: '60 山东' },
    { code: '61', label: '61 江苏（南京省行）' },
    { code: '62', label: '62 浙江' },
    { code: '63', label: '63 安徽' },
    { code: '64', label: '64 福建' },
    { code: '65', label: '65 江西' },
    { code: '70', label: '70 广东（广东省行，不含深圳）' },
    { code: '75', label: '75 湖南' },
    { code: '76', label: '76 湖北' },
    { code: '78', label: '78 海南' },
    { code: '80', label: '80 河南' },
    { code: '81', label: '81 山西' },
    { code: '83', label: '83 新疆' },
    { code: '84', label: '84 内蒙古' },
    { code: '85', label: '85 甘肃' },
    { code: '86', label: '86 宁夏' },
    { code: '87', label: '87 青海' },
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

    const identical = findConsecutiveIdentical(segment, MIN_IDENTICAL_RUN);
    identical.forEach((m) => {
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
    checkSegmentRules,
    evaluateCard,
    formatCardNumber,
    expandPattern,
    generateCandidates,
  };
});
