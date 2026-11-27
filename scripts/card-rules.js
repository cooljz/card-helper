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
    forbidConsecutiveIdentical: true,
    minIdenticalRun: 3,
    forbidSequential: true,
    minSequentialRun: 4,
    ruleScope: 'tail-only', // 'tail-only' | 'tail-and-assigned' | 'from-region'
    forbidDigit4: false,
  };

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

    if (cfg.forbidConsecutiveIdentical) {
      const identical = findConsecutiveIdentical(segment, cfg.minIdenticalRun);
      identical.forEach((m) => {
        violations.push({
          type: 'consecutive_identical',
          segment: m.segment,
          message: `包含连续 ${m.length} 个相同数字「${m.segment}」（不允许 ${cfg.minIdenticalRun} 位及以上连续相同数字）`,
        });
      });
    }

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

    let scopeSlice = clean.slice(8); // default: 'tail-and-assigned' (digits 9-16)
    if (cfg.ruleScope === 'tail-only') {
      scopeSlice = customTail;
    } else if (cfg.ruleScope === 'from-region') {
      scopeSlice = clean.slice(6);
    }

    const tailCheck = checkSegmentRules(customTail, cfg);
    const scopeCheck = checkSegmentRules(scopeSlice, cfg);

    return {
      validFormat: true,
      validBin,
      validLuhn,
      passedRules: scopeCheck.passed,
      passedTailOnlyRules: tailCheck.passed,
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
      violations: scopeCheck.violations,
      tailViolations: tailCheck.violations,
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

  const DOUBLE_DIGIT = [0, 2, 4, 6, 8, 1, 3, 5, 7, 9];
  const INV_DOUBLE_DIGIT = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9];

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

  /**
   * Enumerates all Luhn-valid 16-digit cards for a concrete 5- or 6-digit tail using O(1) check math.
   */
  function enumerateLuhnCardsFast(region, tail, tailLength) {
    const r0 = Number(region[0]);
    const r1 = Number(region[1]);
    const baseFixed = 15 + DOUBLE_DIGIT[r0] + r1; // 223300 weighted sum = 15
    const cards = [];

    if (tailLength === 6) {
      const t0 = Number(tail[0]);
      const t1 = Number(tail[1]);
      const t2 = Number(tail[2]);
      const t3 = Number(tail[3]);
      const t4 = Number(tail[4]);
      const t5 = Number(tail[5]);
      const fixedSum =
        baseFixed + DOUBLE_DIGIT[t0] + t1 + DOUBLE_DIGIT[t2] + t3 + DOUBLE_DIGIT[t4] + t5;

      for (let d8 = 0; d8 <= 9; d8++) {
        const d9 = (10 - ((fixedSum + DOUBLE_DIGIT[d8]) % 10)) % 10;
        const assigned = String(d8) + String(d9);
        cards.push({
          assigned,
          cardNumber: BIN_PREFIX + region + assigned + tail,
        });
      }
    } else {
      const t0 = Number(tail[0]);
      const t1 = Number(tail[1]);
      const t2 = Number(tail[2]);
      const t3 = Number(tail[3]);
      const t4 = Number(tail[4]);
      const fixedSum =
        baseFixed + t0 + DOUBLE_DIGIT[t1] + t2 + DOUBLE_DIGIT[t3] + t4;

      for (let d8 = 0; d8 <= 9; d8++) {
        const w8 = DOUBLE_DIGIT[d8];
        for (let d9 = 0; d9 <= 9; d9++) {
          const neededDoubleD10 = (10 - ((fixedSum + w8 + d9) % 10)) % 10;
          const d10 = INV_DOUBLE_DIGIT[neededDoubleD10];
          const assigned = String(d8) + String(d9) + String(d10);
          cards.push({
            assigned,
            cardNumber: BIN_PREFIX + region + assigned + tail,
          });
        }
      }
    }
    return cards;
  }

  /**
   * Generates candidate self-selected tails of length 5 or 6 based on user preferences and BOC rules.
   */
  function generateCandidateTails({
    tailLength,
    preferredDigits = [],
    excludedDigits = [],
    requiredSubstring = '',
    patterns = {},
    rules = {},
    maxTails = 4200,
  }) {
    const exclSet = new Set(excludedDigits.map(String));
    if (rules.forbidDigit4) exclSet.add('4');

    const allAllowed = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].filter(
      (d) => !exclSet.has(d)
    );
    const prefAllowed = preferredDigits.map(String).filter((d) => !exclSet.has(d));
    const fillDigits = prefAllowed.length > 0 ? prefAllowed : allAllowed;

    if (fillDigits.length === 0) return [];

    const cfg = Object.assign({}, DEFAULT_RULES, rules, { ruleScope: 'tail-only' });
    const reqSub = sanitizeDigits(requiredSubstring);
    const candidates = new Set();

    function tryAdd(tail) {
      if (tail.length !== tailLength) return;
      for (let i = 0; i < tail.length; i++) {
        if (exclSet.has(tail[i])) return;
      }
      if (checkSegmentRules(tail, cfg).passed) {
        candidates.add(tail);
      }
    }

    function cartesianFill(prefix, remaining, digits, limit) {
      if (candidates.size >= limit) return;
      if (remaining === 0) {
        tryAdd(prefix);
        return;
      }
      for (let i = 0; i < digits.length; i++) {
        cartesianFill(prefix + digits[i], remaining - 1, digits, limit);
        if (candidates.size >= limit) return;
      }
    }

    // 1. Required substring embedding
    if (reqSub.length > 0 && reqSub.length <= tailLength) {
      const rem = tailLength - reqSub.length;
      const combos = Math.pow(fillDigits.length, rem);
      for (let pos = 0; pos <= rem; pos++) {
        if (combos <= 1500) {
          const buildEmbed = (idx, leftStr, rightStr) => {
            if (candidates.size >= maxTails) return;
            if (idx === rem) {
              tryAdd(leftStr + reqSub + rightStr);
              return;
            }
            for (let d = 0; d < fillDigits.length; d++) {
              if (idx < pos) {
                buildEmbed(idx + 1, leftStr + fillDigits[d], rightStr);
              } else {
                buildEmbed(idx + 1, leftStr, rightStr + fillDigits[d]);
              }
            }
          };
          buildEmbed(0, '', '');
        } else {
          // Template-based fill around substring
          for (const a of fillDigits) {
            for (const b of fillDigits) {
              const left = a.repeat(Math.min(2, pos)) + (pos > 2 ? b.repeat(pos - 2) : '');
              const rLen = rem - pos;
              const right = a.repeat(Math.min(2, rLen)) + (rLen > 2 ? b.repeat(rLen - 2) : '');
              tryAdd(left.slice(0, pos) + reqSub + right.slice(0, rLen));
              tryAdd(
                Array.from({ length: pos }, (_, k) => (k % 2 === 0 ? a : b)).join('') +
                  reqSub +
                  Array.from({ length: rLen }, (_, k) => (k % 2 === 0 ? a : b)).join('')
              );
            }
          }
        }
      }
      return Array.from(candidates);
    }

    // 2. Small preferred digit set -> full Cartesian product
    if (prefAllowed.length > 0 && Math.pow(prefAllowed.length, tailLength) <= maxTails) {
      cartesianFill('', tailLength, prefAllowed, maxTails);
      return Array.from(candidates);
    }

    // 3. Structural templates for larger/open digit sets
    const digits = fillDigits;

    // 3a. Sequential bridging templates (e.g., 890099 for 6789, 210011 for 4321)
    if (patterns.sequential) {
      const seqPrefixes = [
        '89', '78', '67', '56', '45', '34', '23', '12', '01',
        '10', '21', '32', '43', '54', '65', '76', '87', '98',
      ];
      for (const sp of seqPrefixes) {
        for (const a of digits) {
          for (const b of digits) {
            if (tailLength === 6) {
              tryAdd(sp + a + a + b + b);
              tryAdd(sp + a + b + a + b);
              tryAdd(sp + a + b + b + a);
              tryAdd(sp + a + a + b + a);
            } else {
              tryAdd(sp + a + a + b);
              tryAdd(sp + a + b + a);
              tryAdd(sp + a + b + b);
            }
          }
        }
      }
      // Also pure straights if rules allow
      for (let start = 0; start <= 9; start++) {
        let asc = '';
        let desc = '';
        for (let k = 0; k < tailLength; k++) {
          if (start + k <= 9) asc += String(start + k);
          if (start - k >= 0) desc += String(start - k);
        }
        tryAdd(asc);
        tryAdd(desc);
      }
    }

    // 3b. Identical / Pair / Motif / Palindrome templates
    for (const a of digits) {
      for (const b of digits) {
        if (a === b) continue;
        if (tailLength === 6) {
          tryAdd(a + a + b + b + a + a); // AABBAA
          tryAdd(a + b + a + b + a + b); // ABABAB
          tryAdd(a + a + b + a + b + a); // AABABA
          tryAdd(a + b + b + a + b + b); // ABBABB
          tryAdd(a + b + a + a + b + a); // ABAABA
          tryAdd(a + a + b + b + b + a); // filtered if 3-run
          tryAdd(a + b + b + b + a + a); // filtered if 3-run
        } else {
          tryAdd(a + a + b + b + a); // AABBA
          tryAdd(a + b + a + b + a); // ABABA
          tryAdd(a + a + b + a + b); // AABAB
          tryAdd(a + b + b + a + a); // ABBAA
          tryAdd(a + b + a + b + b); // ABABB
        }
      }
    }

    // 3c. 3-digit motifs & diverse AABBCC / ABCCBA / XXABCD
    for (let i = 0; i < digits.length && candidates.size < maxTails; i++) {
      const a = digits[i];
      for (let j = 0; j < digits.length && candidates.size < maxTails; j++) {
        const b = digits[j];
        for (let k = 0; k < digits.length && candidates.size < maxTails; k++) {
          const c = digits[k];
          if (tailLength === 6) {
            tryAdd(a + b + c + a + b + c); // ABCABC
            tryAdd(a + b + c + c + b + a); // ABCCBA
            tryAdd(a + a + b + b + c + c); // AABBCC
            tryAdd(a + a + b + c + b + c); // AABCBC
          } else {
            tryAdd(a + b + c + b + a); // ABCBA
            tryAdd(a + a + b + c + c); // AABCC
            tryAdd(a + b + c + a + b); // ABCAB
          }
        }
      }
    }

    return Array.from(candidates).slice(0, maxTails);
  }

  /**
   * Recommends optimal 6-digit and 5-digit self-selected tails for a given region and preferences.
   */
  function recommendStrategies({
    region,
    preferredDigits = [],
    excludedDigits = [],
    requiredSubstring = '',
    patterns = {},
    rules = {},
    limit = 15,
  }) {
    const cleanRegion = sanitizeDigits(region);
    if (!/^\d{2}$/.test(cleanRegion)) {
      return {
        ok: false,
        error: '地区号必须为 2 位数字（00–99）',
        tail6: [],
        tail5: [],
      };
    }

    const prefList = preferredDigits.map(String);
    const reqSub = sanitizeDigits(requiredSubstring);
    const cfg = Object.assign({}, DEFAULT_RULES, rules);

    const hasStructuralPattern = Boolean(
      patterns.identical ||
        patterns.motif ||
        patterns.sequential ||
        patterns.palindrome ||
        (patterns.substring && reqSub.length > 0)
    );
    const useDensity = Boolean(patterns.density) || (!hasStructuralPattern && prefList.length > 0);
    const identicalTarget = Number(patterns.identicalLen) === 3 ? 3 : 4;
    const motifType = patterns.motifType || 'any';

    function evaluatePool(tailLength) {
      const tails = generateCandidateTails({
        tailLength,
        preferredDigits: prefList,
        excludedDigits,
        requiredSubstring: patterns.substring ? reqSub : '',
        patterns,
        rules: cfg,
        maxTails: tailLength === 5 ? 1050 : 4096,
      });

      const customStartIndex = tailLength === 6 ? 10 : 11;
      const scored = [];

      for (const tail of tails) {
        const luhnCards = enumerateLuhnCardsFast(cleanRegion, tail, tailLength);
        const totalM = luhnCards.length; // 10 or 100
        let sumScore = 0;
        let maxDensity8 = 0;
        let maxDensity10 = 0;
        let tripleCount = 0;
        let quadCount = 0;
        let pentaCount = 0;
        let motifHitCount = 0;
        let seqHitCount = 0;
        let palHitCount = 0;
        let substrHitCount = 0;
        let primaryHitCount = 0;
        let compliantCount = 0;
        let bestCard = null;
        let bestCardScore = -1;

        for (const item of luhnCards) {
          // Check strict scope rules if user enabled tail-and-assigned or from-region
          if (cfg.ruleScope !== 'tail-only') {
            const scopeSlice =
              cfg.ruleScope === 'from-region'
                ? item.cardNumber.slice(6)
                : item.cardNumber.slice(8);
            if (!checkSegmentRules(scopeSlice, cfg).passed) {
              continue;
            }
          }
          compliantCount += 1;

          const a = analyzeCardPatterns(item.cardNumber, {
            preferredDigits: prefList,
            requiredSubstring: patterns.substring ? reqSub : '',
          });

          if (a.densityCount8 > maxDensity8) maxDensity8 = a.densityCount8;
          if (a.densityCount10 > maxDensity10) maxDensity10 = a.densityCount10;
          if (a.maxIdenticalLen >= 3) tripleCount += 1;
          if (a.maxIdenticalLen >= 4) quadCount += 1;
          if (a.maxIdenticalLen >= 5) pentaCount += 1;

          const matchingMotifs =
            motifType === 'any'
              ? a.motifs
              : a.motifs.filter((m) => m.kind === motifType);
          const matchingMotifs10 =
            motifType === 'any'
              ? a.motifs10
              : a.motifs10.filter((m) => m.kind === motifType);

          if (matchingMotifs.length > 0) motifHitCount += 1;
          if (a.maxSequentialLen >= 3) seqHitCount += 1;
          if (a.maxPalindromeLen >= 4) palHitCount += 1;
          if (a.hasSubstring) substrHitCount += 1;

          let cardScore = 0;
          let hitsPrimary = true;

          if (useDensity && prefList.length > 0) {
            cardScore += (a.densityCount8 / 8) * 34;
            if (a.densityCount8 === 8) cardScore += 22;
            if (a.densityCount10 === 10) cardScore += 8;
          }

          if (patterns.identical) {
            if (a.maxIdenticalLen >= 5) {
              cardScore += 58;
            } else if (a.maxIdenticalLen === 4) {
              cardScore += 46;
            } else if (a.maxIdenticalLen === 3) {
              cardScore += identicalTarget === 3 ? 36 : 16;
            }
            if (a.maxIdenticalLen < identicalTarget) hitsPrimary = false;
          }

          if (patterns.motif) {
            const bestMotifLen8 = matchingMotifs.reduce((m, x) => Math.max(m, x.length), 0);
            const bestMotifLen10 = matchingMotifs10.reduce((m, x) => Math.max(m, x.length), 0);
            if (bestMotifLen8 >= 4) {
              cardScore += 18 + (bestMotifLen8 - 4) * 6;
              if (bestMotifLen10 > bestMotifLen8) cardScore += 6;
            } else {
              hitsPrimary = false;
            }
          }

          if (patterns.sequential) {
            if (a.maxSequentialLen >= 5) {
              cardScore += 54;
            } else if (a.maxSequentialLen === 4) {
              cardScore += 44;
            } else if (a.maxSequentialLen === 3) {
              cardScore += 22;
            } else {
              hitsPrimary = false;
            }
          }

          if (patterns.palindrome) {
            if (a.maxPalindromeLen >= 6) {
              cardScore += 36;
            } else if (a.maxPalindromeLen >= 4) {
              cardScore += 22;
            } else {
              hitsPrimary = false;
            }
          }

          if (patterns.substring && reqSub.length > 0) {
            if (a.hasSubstring) {
              cardScore += 44;
              if (tail.includes(reqSub)) cardScore += 10;
            } else {
              hitsPrimary = false;
            }
          }

          if (hitsPrimary) primaryHitCount += 1;
          sumScore += cardScore;

          if (cardScore > bestCardScore) {
            bestCardScore = cardScore;
            bestCard = {
              cardNumber: item.cardNumber,
              formattedCard: formatCardNumber(item.cardNumber),
              assigned: item.assigned,
              customTail: tail,
              customStartIndex,
              analysis: a,
              matchingMotifs,
              score: cardScore,
            };
          }
        }

        if (compliantCount === 0 || !bestCard) continue;

        const avgScore = sumScore / totalM;
        const hitRate = primaryHitCount / totalM;
        const rawTotal =
          tailLength === 6
            ? bestCardScore * 0.65 + avgScore * 0.35 + hitRate * 12
            : bestCardScore * 0.45 + avgScore * 0.55 + hitRate * 20;

        // Build highlight tags for the best card
        const highlights = [];
        const ba = bestCard.analysis;
        if (ba.maxIdenticalLen >= 3) {
          const IDENTICAL_LABELS = {
            3: '三连',
            4: '四连',
            5: '五连',
            6: '六连',
            7: '七连',
            8: '八连',
          };
          const run = ba.identicalRuns.find((r) => r.length === ba.maxIdenticalLen) || ba.identicalRuns[0];
          const label = IDENTICAL_LABELS[ba.maxIdenticalLen] || `${ba.maxIdenticalLen}连`;
          highlights.push(`${label} ${run.segment}`);
        }
        if (prefList.length > 0) {
          if (ba.densityCount10 === 10) {
            highlights.push(`后10位全 ${prefList.join('/')}`);
          } else if (ba.densityCount8 === 8) {
            highlights.push(`后8位全 ${prefList.join('/')}`);
          } else if (ba.densityCount8 >= 6) {
            highlights.push(`偏好密度 ${ba.densityCount8}/8`);
          }
        }
        if (bestCard.matchingMotifs.length > 0) {
          const topM = bestCard.matchingMotifs[0];
          highlights.push(`${topM.segment} (${topM.kind})`);
        }
        if (ba.maxSequentialLen >= 3) {
          const seq = ba.sequentialRuns.find((s) => s.length === ba.maxSequentialLen);
          highlights.push(`${seq.length}位顺子 ${seq.segment}`);
        }
        if (ba.maxPalindromeLen >= 4) {
          highlights.push(`对称 ${ba.palindromes[0].segment}`);
        }
        if (ba.hasSubstring) {
          highlights.push(`含 ${reqSub}`);
        }

        scored.push({
          tail,
          tailLength,
          totalPool: totalM,
          compliantCount,
          score: Math.round(rawTotal * 10) / 10,
          bestCard,
          highlights,
          stats: {
            maxDensity8,
            maxDensity10,
            tripleCount,
            quadCount,
            pentaCount,
            motifHitCount,
            seqHitCount,
            palHitCount,
            substrHitCount,
            primaryHitCount,
          },
        });
      }

      scored.sort((a, b) => b.score - a.score || b.stats.primaryHitCount - a.stats.primaryHitCount);
      return scored.slice(0, limit);
    }

    return {
      ok: true,
      region: cleanRegion,
      tail6: evaluatePool(6),
      tail5: evaluatePool(5),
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
    recommendStrategies,
  };
});
