// Single-card scoring (SPEC 6.1 and 9). The factory must stay self-contained:
// its source is sent to the background worker with factory.toString().
(function (root, factory) {
  const api = factory();
  api.factory = factory;
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BocScoring = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WINDOW = 8;
  const RUN_LABELS = { 3: '三连', 4: '四连', 5: '五连' };

  // Longest run of equal adjacent digits.
  function longestRun(d) {
    let best = 1;
    let length = 1;
    for (let i = 1; i < WINDOW; i++) {
      length = d[i] === d[i - 1] ? length + 1 : 1;
      if (length > best) best = length;
    }
    return best;
  }

  // Longest +1 or -1 run; 9 and 0 are not adjacent.
  function longestStraight(d) {
    let best = 1;
    let length = 1;
    let direction = 0;
    for (let i = 1; i < WINDOW; i++) {
      const delta = d[i] - d[i - 1];
      if (delta === 1 || delta === -1) {
        length = delta === direction ? length + 1 : 2;
        direction = delta;
        if (length > best) best = length;
      } else {
        length = 1;
        direction = 0;
      }
    }
    return best;
  }

  // Longest palindrome of length >= 4 whose digits are not all identical, else 0.
  function longestPalindrome(d) {
    let best = 0;
    // Centres run over 2 * WINDOW - 1 positions (on a digit or between two).
    for (let centre = 1; centre < 2 * WINDOW - 2; centre++) {
      let left = centre >> 1;
      let right = left + (centre & 1);
      let varied = false;
      const first = d[left];
      while (left >= 0 && right < WINDOW && d[left] === d[right]) {
        if (d[left] !== first || d[right] !== first) varied = true;
        const length = right - left + 1;
        if (varied && length >= 4 && length > best) best = length;
        left -= 1;
        right += 1;
      }
    }
    return best;
  }

  // Per start offset: position pairs that must be equal and pairs that must differ.
  function compileTemplate(template) {
    const offsets = [];
    for (let at = 0; at + template.length <= WINDOW; at++) {
      const equal = [];
      const unequal = [];
      const firstSeen = [];
      for (let i = 0; i < template.length; i++) {
        const known = firstSeen.find((j) => template[j] === template[i]);
        if (known === undefined) {
          firstSeen.forEach((j) => unequal.push(at + j, at + i));
          firstSeen.push(i);
        } else {
          equal.push(at + known, at + i);
        }
      }
      // Equalities first: they reject most non-matching cards immediately.
      offsets.push({ equal: Uint8Array.from(equal), unequal: Uint8Array.from(unequal) });
    }
    return offsets;
  }

  function digitMask(list) {
    let mask = 0;
    for (let i = 0; i < list.length; i++) mask |= 1 << Number(list[i]);
    return mask;
  }

  function compileScorer(preferences, excluded) {
    const p = preferences || {};
    const preferredMask = digitMask(p.digits || []);
    const excludedMask = digitMask(excluded || []);
    const singleRepeat = Boolean(p.singleRepeat);
    const straight = Boolean(p.straight);
    const palindrome = Boolean(p.palindrome);
    const identical = p.identical || 0;
    const template = p.template ? compileTemplate(p.template) : null;
    const substring = Uint8Array.from(p.substring || '', Number);
    const counts = new Uint8Array(10);

    const degreeCount =
      (preferredMask ? 1 : 0) + (singleRepeat ? 1 : 0) + (straight ? 1 : 0) + (palindrome ? 1 : 0);

    function matchesTemplate(d) {
      if (template === null) return false;
      next: for (let o = 0; o < template.length; o++) {
        const equal = template[o].equal;
        for (let i = 0; i < equal.length; i += 2) {
          if (d[equal[i]] !== d[equal[i + 1]]) continue next;
        }
        const unequal = template[o].unequal;
        for (let i = 0; i < unequal.length; i += 2) {
          if (d[unequal[i]] === d[unequal[i + 1]]) continue next;
        }
        return true;
      }
      return false;
    }

    function containsSubstring(d) {
      const length = substring.length;
      next: for (let at = 0; at + length <= WINDOW; at++) {
        for (let i = 0; i < length; i++) {
          if (d[at + i] !== substring[i]) continue next;
        }
        return true;
      }
      return false;
    }

    // Returns the comparison key: 0 for a zero card, else 1 + hits * 100 + degreeSum.
    // Called about 20 million times per full ranking, so it must not allocate.
    function scoreDigits(d) {
      if (excludedMask !== 0) {
        for (let i = 0; i < WINDOW; i++) {
          if ((excludedMask >> d[i]) & 1) return 0;
        }
      }
      if (substring.length !== 0 && !containsSubstring(d)) return 0;

      let hits = 0;
      let sum = 0;
      if (preferredMask !== 0) {
        let preferred = 0;
        for (let i = 0; i < WINDOW; i++) preferred += (preferredMask >> d[i]) & 1;
        sum += preferred;
        if (preferred === WINDOW) hits += 1;
      }
      if (singleRepeat) {
        counts.fill(0);
        let most = 0;
        for (let i = 0; i < WINDOW; i++) {
          const digit = d[i];
          if (preferredMask !== 0 && !((preferredMask >> digit) & 1)) continue;
          const count = (counts[digit] += 1);
          if (count > most) most = count;
        }
        sum += most;
      }
      if (identical !== 0 && longestRun(d) >= identical) hits += 1;
      if (template !== null && matchesTemplate(d)) hits += 1;
      if (straight) {
        const length = longestStraight(d);
        if (length >= 3) {
          hits += 1;
          sum += length;
        }
      }
      if (palindrome) {
        const length = longestPalindrome(d);
        if (length >= 4) {
          hits += 1;
          sum += length;
        }
      }
      return 1 + hits * 100 + sum;
    }

    return { degreeCount, matchesTemplate, scoreDigits };
  }

  function decodeKey(key) {
    if (key === 0) return { zero: true, hits: 0, degreeSum: 0 };
    return { zero: false, hits: Math.floor((key - 1) / 100), degreeSum: (key - 1) % 100 };
  }

  // Labels for the selected preferences a card matches, in fixed order.
  function buildTags(d, p, matchesTemplate) {
    const tags = [];
    const preferred = (p.digits || []).map(Number);
    if (preferred.length) {
      const count = d.filter((digit) => preferred.includes(digit)).length;
      if (count >= 1) tags.push(`${count}位偏好数字`);
    }
    if (p.singleRepeat) {
      const counts = new Array(10).fill(0);
      d.forEach((digit) => {
        if (!preferred.length || preferred.includes(digit)) counts[digit] += 1;
      });
      const most = Math.max(...counts);
      if (most >= 2) {
        tags.push(
          counts
            .map((count, digit) => (count === most ? `${most}个${digit}` : null))
            .filter(Boolean)
            .join('、')
        );
      }
    }
    if (p.identical && longestRun(d) >= p.identical) tags.push(RUN_LABELS[p.identical]);
    if (p.template && matchesTemplate(d)) tags.push(p.template);
    if (p.straight) {
      const length = longestStraight(d);
      if (length >= 3) tags.push(`顺子${length}`);
    }
    if (p.palindrome) {
      const length = longestPalindrome(d);
      if (length >= 4) tags.push(`回文${length}`);
    }
    return tags;
  }

  function scoreCard(cardNumber16, preferences, excluded) {
    const p = preferences || {};
    const text = String(cardNumber16).slice(8, 16);
    const d = Array.from(text, Number);
    const scorer = compileScorer(p, excluded);
    const key = scorer.scoreDigits(d);
    const excludedFound = Array.from(new Set(excluded || []))
      .filter((digit) => text.includes(digit))
      .sort();
    const decoded = decodeKey(key);
    return {
      zero: decoded.zero,
      excludedFound,
      missingSubstring: Boolean(p.substring) && !text.includes(p.substring),
      hits: decoded.hits,
      degreeSum: decoded.degreeSum,
      degreeCount: scorer.degreeCount,
      key,
      tags: buildTags(d, p, scorer.matchesTemplate),
    };
  }

  // Display rounding only; comparisons always use the exact eighths.
  function formatPercent(degreeSum, degreeCount) {
    if (degreeCount === 0) return null;
    return Math.round((degreeSum * 100) / (8 * degreeCount));
  }

  function formatScore(score, degreeCount, options) {
    if (score.zero) return '零分';
    const percent = formatPercent(score.degreeSum, degreeCount);
    if (percent === null) return `${score.hits}项`;
    const separator = options && options.compact ? '' : ' ';
    return `${score.hits}项${separator}${percent}%`;
  }

  return { compileScorer, decodeKey, scoreCard, formatPercent, formatScore };
});
