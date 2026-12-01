(function (root, factory) {
  const api = factory();
  api.factory = factory;
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BocScoring = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const IDENTICAL_LABELS = {
    3: '三连',
    4: '四连',
    5: '五连',
  };

  function buildTemplateMatcher(template) {
    if (typeof template !== 'string' || template.length < 4 || template.length > 8) {
      return null;
    }
    const len = template.length;
    const maxStart = 8 - len;
    const firstPos = {};
    const eqA = [];
    const eqB = [];
    const distinctPos = [];

    for (let i = 0; i < len; i++) {
      const ch = template[i];
      if (firstPos[ch] !== undefined) {
        eqA.push(firstPos[ch]);
        eqB.push(i);
      } else {
        firstPos[ch] = i;
        distinctPos.push(i);
      }
    }

    const neqA = [];
    const neqB = [];
    for (let i = 0; i < distinctPos.length; i++) {
      for (let j = i + 1; j < distinctPos.length; j++) {
        neqA.push(distinctPos[i]);
        neqB.push(distinctPos[j]);
      }
    }

    const eqLen = eqA.length;
    const neqLen = neqA.length;

    return function matchesTemplate(d) {
      for (let start = 0; start <= maxStart; start++) {
        let ok = true;
        for (let i = 0; i < eqLen; i++) {
          if (d[start + eqA[i]] !== d[start + eqB[i]]) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        for (let i = 0; i < neqLen; i++) {
          if (d[start + neqA[i]] === d[start + neqB[i]]) {
            ok = false;
            break;
          }
        }
        if (ok) return true;
      }
      return false;
    };
  }

  function maxConsecutiveIdentical(d) {
    let maxRun = 1;
    let cur = 1;
    for (let i = 1; i < 8; i++) {
      if (d[i] === d[i - 1]) {
        cur += 1;
        if (cur > maxRun) maxRun = cur;
      } else {
        cur = 1;
      }
    }
    return maxRun;
  }

  function maxStraightLength(d) {
    let maxLen = 1;
    let curLen = 1;
    let curDir = 0;
    for (let i = 1; i < 8; i++) {
      const diff = d[i] - d[i - 1];
      if (diff === 1 || diff === -1) {
        if (diff === curDir) {
          curLen += 1;
        } else {
          curDir = diff;
          curLen = 2;
        }
        if (curLen > maxLen) maxLen = curLen;
      } else {
        curDir = 0;
        curLen = 1;
      }
    }
    return maxLen;
  }

  function maxPalindromeLength(d) {
    for (let len = 8; len >= 4; len--) {
      const half = len >> 1;
      for (let start = 0; start <= 8 - len; start++) {
        let isPal = true;
        for (let k = 0; k < half; k++) {
          if (d[start + k] !== d[start + len - 1 - k]) {
            isPal = false;
            break;
          }
        }
        if (!isPal) continue;
        const first = d[start];
        let hasVariety = false;
        for (let k = 1; k < len; k++) {
          if (d[start + k] !== first) {
            hasVariety = true;
            break;
          }
        }
        if (hasVariety) return len;
      }
    }
    return 0;
  }

  function compileScorer(preferences, excluded) {
    const p = preferences || {};
    const prefDigits = Array.isArray(p.digits) ? p.digits : [];
    const hasPrefDigits = prefDigits.length > 0;
    let prefMask = 0;
    for (let i = 0; i < prefDigits.length; i++) {
      const num = Number(prefDigits[i]);
      if (num >= 0 && num <= 9) prefMask |= 1 << num;
    }

    const singleRepeat = Boolean(p.singleRepeat);
    const straight = Boolean(p.straight);
    const palindrome = Boolean(p.palindrome);
    const identicalTarget = p.identical === 3 || p.identical === 4 || p.identical === 5 ? p.identical : 0;
    const templateMatcher = buildTemplateMatcher(p.template);

    const subStr = typeof p.substring === 'string' ? p.substring : '';
    const subLen = subStr.length;
    const subDigits = new Int32Array(subLen);
    for (let i = 0; i < subLen; i++) {
      subDigits[i] = subStr.charCodeAt(i) - 48;
    }

    const exclArr = Array.isArray(excluded) ? excluded : [];
    let exclMask = 0;
    for (let i = 0; i < exclArr.length; i++) {
      const num = Number(exclArr[i]);
      if (num >= 0 && num <= 9) exclMask |= 1 << num;
    }

    const degreeCount =
      (hasPrefDigits ? 1 : 0) +
      (singleRepeat ? 1 : 0) +
      (straight ? 1 : 0) +
      (palindrome ? 1 : 0);

    const counts = new Int32Array(10);

    function matchesTemplate(d) {
      return templateMatcher ? templateMatcher(d) : false;
    }

    function scoreDigits(d) {
      if (exclMask !== 0) {
        for (let i = 0; i < 8; i++) {
          if ((exclMask & (1 << d[i])) !== 0) return 0;
        }
      }

      if (subLen > 0) {
        let found = false;
        const maxStart = 8 - subLen;
        for (let start = 0; start <= maxStart; start++) {
          let match = true;
          for (let k = 0; k < subLen; k++) {
            if (d[start + k] !== subDigits[k]) {
              match = false;
              break;
            }
          }
          if (match) {
            found = true;
            break;
          }
        }
        if (!found) return 0;
      }

      let hits = 0;
      let degreeSum = 0;

      if (hasPrefDigits || singleRepeat) {
        let prefCount = 0;
        if (singleRepeat) {
          for (let k = 0; k < 10; k++) counts[k] = 0;
          for (let i = 0; i < 8; i++) {
            const v = d[i];
            counts[v] += 1;
            if (hasPrefDigits && (prefMask & (1 << v)) !== 0) {
              prefCount += 1;
            }
          }
          let maxRep = 0;
          if (hasPrefDigits) {
            for (let k = 0; k < 10; k++) {
              if ((prefMask & (1 << k)) !== 0 && counts[k] > maxRep) {
                maxRep = counts[k];
              }
            }
          } else {
            for (let k = 0; k < 10; k++) {
              if (counts[k] > maxRep) {
                maxRep = counts[k];
              }
            }
          }
          degreeSum += maxRep;
        } else {
          for (let i = 0; i < 8; i++) {
            if ((prefMask & (1 << d[i])) !== 0) {
              prefCount += 1;
            }
          }
        }

        if (hasPrefDigits) {
          if (prefCount === 8) hits += 1;
          degreeSum += prefCount;
        }
      }

      if (identicalTarget > 0) {
        if (maxConsecutiveIdentical(d) >= identicalTarget) {
          hits += 1;
        }
      }

      if (templateMatcher !== null) {
        if (templateMatcher(d)) {
          hits += 1;
        }
      }

      if (straight) {
        const maxSeq = maxStraightLength(d);
        if (maxSeq >= 3) {
          hits += 1;
          degreeSum += maxSeq;
        }
      }

      if (palindrome) {
        const maxPal = maxPalindromeLength(d);
        if (maxPal >= 4) {
          hits += 1;
          degreeSum += maxPal;
        }
      }

      return 1 + hits * 100 + degreeSum;
    }

    return {
      degreeCount,
      matchesTemplate,
      scoreDigits,
    };
  }

  function decodeKey(key) {
    if (key === 0) {
      return { zero: true, hits: 0, degreeSum: 0 };
    }
    const v = key - 1;
    const hits = Math.floor(v / 100);
    const degreeSum = v % 100;
    return { zero: false, hits, degreeSum };
  }

  function scoreCard(cardNumber16, preferences, excluded) {
    const p = preferences || {};
    const exclArr = Array.isArray(excluded) ? excluded : [];
    const tail8 = String(cardNumber16).slice(8, 16);
    const d = new Int32Array(8);
    for (let i = 0; i < 8; i++) {
      d[i] = tail8.charCodeAt(i) - 48;
    }

    const exclSet = new Set(exclArr.map(String));
    const foundExcl = new Set();
    for (let i = 0; i < 8; i++) {
      const ch = tail8[i];
      if (exclSet.has(ch)) foundExcl.add(ch);
    }
    const excludedFound = Array.from(foundExcl).sort();

    const subStr = typeof p.substring === 'string' ? p.substring : '';
    const missingSubstring = Boolean(subStr.length > 0 && !tail8.includes(subStr));

    const prefDigits = Array.isArray(p.digits) ? p.digits : [];
    const hasPrefDigits = prefDigits.length > 0;
    let prefMask = 0;
    for (let i = 0; i < prefDigits.length; i++) {
      const num = Number(prefDigits[i]);
      if (num >= 0 && num <= 9) prefMask |= 1 << num;
    }

    const singleRepeat = Boolean(p.singleRepeat);
    const straight = Boolean(p.straight);
    const palindrome = Boolean(p.palindrome);
    const identicalTarget = p.identical === 3 || p.identical === 4 || p.identical === 5 ? p.identical : 0;
    const templateMatcher = buildTemplateMatcher(p.template);

    const degreeCount =
      (hasPrefDigits ? 1 : 0) +
      (singleRepeat ? 1 : 0) +
      (straight ? 1 : 0) +
      (palindrome ? 1 : 0);

    const counts = new Int32Array(10);
    let prefCount = 0;
    for (let i = 0; i < 8; i++) {
      const v = d[i];
      counts[v] += 1;
      if (hasPrefDigits && (prefMask & (1 << v)) !== 0) {
        prefCount += 1;
      }
    }

    const tags = [];
    if (hasPrefDigits && prefCount >= 1) {
      tags.push(`${prefCount}位偏好数字`);
    }

    if (singleRepeat) {
      let maxRep = 0;
      for (let k = 0; k < 10; k++) {
        if (hasPrefDigits && (prefMask & (1 << k)) === 0) continue;
        if (counts[k] > maxRep) maxRep = counts[k];
      }
      if (maxRep >= 2) {
        const repParts = [];
        for (let k = 0; k < 10; k++) {
          if (hasPrefDigits && (prefMask & (1 << k)) === 0) continue;
          if (counts[k] === maxRep) repParts.push(`${maxRep}个${k}`);
        }
        tags.push(repParts.join('、'));
      }
    }

    const maxIdentical = identicalTarget > 0 ? maxConsecutiveIdentical(d) : 0;
    if (identicalTarget > 0 && maxIdentical >= identicalTarget) {
      tags.push(IDENTICAL_LABELS[identicalTarget]);
    }

    const templateMatched = templateMatcher !== null ? templateMatcher(d) : false;
    if (templateMatched) {
      tags.push(p.template);
    }

    const maxSeq = straight ? maxStraightLength(d) : 0;
    if (straight && maxSeq >= 3) {
      tags.push(`顺子${maxSeq}`);
    }

    const maxPal = palindrome ? maxPalindromeLength(d) : 0;
    if (palindrome && maxPal >= 4) {
      tags.push(`回文${maxPal}`);
    }

    const zero = excludedFound.length > 0 || missingSubstring;
    if (zero) {
      return {
        zero: true,
        excludedFound,
        missingSubstring,
        hits: 0,
        degreeSum: 0,
        degreeCount,
        key: 0,
        tags,
      };
    }

    const scorer = compileScorer(p, exclArr);
    const key = scorer.scoreDigits(d);
    const decoded = decodeKey(key);

    return {
      zero: false,
      excludedFound,
      missingSubstring,
      hits: decoded.hits,
      degreeSum: decoded.degreeSum,
      degreeCount,
      key,
      tags,
    };
  }

  function formatPercent(degreeSum, degreeCount) {
    if (!degreeCount) return null;
    return Math.round((degreeSum * 100) / (8 * degreeCount));
  }

  function formatScore(score, degreeCount, options) {
    if (!score || score.zero) return '零分';
    const pct = formatPercent(score.degreeSum, degreeCount);
    if (pct === null) return `${score.hits}项`;
    if (options && options.compact) return `${score.hits}项${pct}%`;
    return `${score.hits}项 ${pct}%`;
  }

  return {
    compileScorer,
    decodeKey,
    scoreCard,
    formatPercent,
    formatScore,
  };
});
