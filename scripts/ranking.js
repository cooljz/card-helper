(function (root, factory) {
  const Scoring =
    typeof module === 'object' && module.exports ? require('./scoring.js') : root.BocScoring;
  const api = factory(Scoring);
  api.factory = factory;
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BocRanking = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Scoring) {
  'use strict';

  const DOUBLE_DIGIT = [0, 2, 4, 6, 8, 1, 3, 5, 7, 9];
  const INV_DOUBLE_DIGIT = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9];
  const KEY_BASE = 540; // > max possible key (1 + 5*100 + 32 = 533)

  function hasStraightFromStart(d, len, minRun) {
    let dir = 0;
    let run = 1;
    for (let i = 1; i < len; i++) {
      const diff = d[i] - d[i - 1];
      if (diff === 1 || diff === -1) {
        if (diff === dir) {
          run += 1;
        } else {
          dir = diff;
          run = 2;
        }
        if (run >= minRun) return true;
      } else {
        dir = 0;
        run = 1;
      }
    }
    return false;
  }

  function formatDistribution(keys10) {
    const dist = [];
    let i = 0;
    while (i < 10) {
      const k = keys10[i];
      let j = i + 1;
      while (j < 10 && keys10[j] === k) j++;
      const dec = Scoring.decodeKey(k);
      dist.push({
        zero: dec.zero,
        hits: dec.hits,
        degreeSum: dec.degreeSum,
        count: j - i,
      });
      i = j;
    }
    return dist;
  }

  function createJob({ region, preferences = {}, excluded = [], rules = {} }) {
    if (typeof region !== 'string' || !/^\d{2}$/.test(region)) {
      throw new Error('region must be exactly 2 digits');
    }

    const r0 = region.charCodeAt(0) - 48;
    const r1 = region.charCodeAt(1) - 48;
    const baseRegionSum = 15 + DOUBLE_DIGIT[r0] + r1;

    const forbidSequential = Boolean(rules && rules.forbidSequential);
    const minSequentialRun =
      rules && typeof rules.minSequentialRun === 'number' ? rules.minSequentialRun : 4;

    let exclMask = 0;
    if (Array.isArray(excluded)) {
      for (let i = 0; i < excluded.length; i++) {
        const d = Number(excluded[i]);
        if (d >= 0 && d <= 9) exclMask |= 1 << d;
      }
    }

    const scorer = Scoring.compileScorer(preferences, excluded);
    const hasTemplate = Boolean(preferences && preferences.template);
    let templateMatched = hasTemplate ? false : null;

    // 5-digit storage (100,000)
    const listed5 = new Uint8Array(100000);
    const bestKey5 = new Uint16Array(100000);
    const bestCount5 = new Uint8Array(100000);
    const sumHits5 = new Uint16Array(100000);
    const sumDegree5 = new Uint16Array(100000);
    const bestAssigned5 = new Uint16Array(100000);

    // 6-digit storage (1,000,000)
    const listed6 = new Uint8Array(1000000);
    const keys6 = new Uint16Array(1000000 * 10);
    const bestAssigned6 = new Uint8Array(1000000);

    // Reusable scratch buffers (zero allocations in step)
    const d8 = new Int32Array(8);
    const sDigits = new Int32Array(5);
    const t6Digits = new Int32Array(6);
    const valid6 = new Uint8Array(10);
    const buf6 = Array.from({ length: 10 }, () => new Uint16Array(10));
    const buf6BestKey = new Int32Array(10);
    const buf6BestAssigned = new Uint8Array(10);

    let done = 0;
    const total = 100000;

    function step(count) {
      const target = Math.min(total, done + Math.max(0, count | 0));
      for (let s = done; s < target; s++) {
        let tmp = s;
        sDigits[4] = tmp % 10;
        tmp = (tmp / 10) | 0;
        sDigits[3] = tmp % 10;
        tmp = (tmp / 10) | 0;
        sDigits[2] = tmp % 10;
        tmp = (tmp / 10) | 0;
        sDigits[1] = tmp % 10;
        sDigits[0] = (tmp / 10) | 0;

        const s0 = sDigits[0];
        const s1 = sDigits[1];
        const s2 = sDigits[2];
        const s3 = sDigits[3];
        const s4 = sDigits[4];

        // 5-digit tail filter: excluded, 3-identical, sequential
        if (
          exclMask !== 0 &&
          (exclMask & ((1 << s0) | (1 << s1) | (1 << s2) | (1 << s3) | (1 << s4))) !== 0
        ) {
          continue;
        }
        if ((s0 === s1 && s1 === s2) || (s1 === s2 && s2 === s3) || (s2 === s3 && s3 === s4)) {
          continue;
        }
        if (forbidSequential && hasStraightFromStart(sDigits, 5, minSequentialRun)) {
          continue;
        }

        // Prepare valid6 for each d11 in 0..9
        t6Digits[1] = s0;
        t6Digits[2] = s1;
        t6Digits[3] = s2;
        t6Digits[4] = s3;
        t6Digits[5] = s4;
        for (let d11 = 0; d11 < 10; d11++) {
          if (exclMask !== 0 && (exclMask & (1 << d11)) !== 0) {
            valid6[d11] = 0;
            continue;
          }
          if (d11 === s0 && s0 === s1) {
            valid6[d11] = 0;
            continue;
          }
          if (forbidSequential) {
            t6Digits[0] = d11;
            if (hasStraightFromStart(t6Digits, 6, minSequentialRun)) {
              valid6[d11] = 0;
              continue;
            }
          }
          valid6[d11] = 1;
          buf6BestKey[d11] = -1;
        }

        d8[3] = s0;
        d8[4] = s1;
        d8[5] = s2;
        d8[6] = s3;
        d8[7] = s4;

        const fixed =
          baseRegionSum +
          s0 +
          DOUBLE_DIGIT[s1] +
          s2 +
          DOUBLE_DIGIT[s3] +
          s4;

        let bKey5 = -1;
        let bCount5 = 0;
        let bAssigned5 = 0;
        let sHits5 = 0;
        let sDeg5 = 0;
        let nonZero5 = 0;

        for (let d9 = 0; d9 < 10; d9++) {
          d8[0] = d9;
          const base9 = fixed + DOUBLE_DIGIT[d9];
          for (let d10 = 0; d10 < 10; d10++) {
            d8[1] = d10;
            const x = (base9 + d10) % 10;
            const d11 = INV_DOUBLE_DIGIT[(10 - x) % 10];
            d8[2] = d11;

            const key = scorer.scoreDigits(d8);

            if (hasTemplate && !templateMatched) {
              const cardHasExcl =
                exclMask !== 0 &&
                (exclMask & ((1 << d9) | (1 << d10) | (1 << d11))) !== 0;
              if (!cardHasExcl && valid6[d11] === 1 && scorer.matchesTemplate(d8)) {
                templateMatched = true;
              }
            }

            if (key > 0) {
              nonZero5 += 1;
              const v = key - 1;
              sHits5 += (v / 100) | 0;
              sDeg5 += v % 100;
            }

            if (key > bKey5) {
              bKey5 = key;
              bCount5 = 1;
              bAssigned5 = d9 * 100 + d10 * 10 + d11;
            } else if (key === bKey5) {
              bCount5 += 1;
            }

            if (valid6[d11] === 1) {
              buf6[d11][d9] = key;
              if (key > buf6BestKey[d11]) {
                buf6BestKey[d11] = key;
                buf6BestAssigned[d11] = d9 * 10 + d10;
              }
            }
          }
        }

        if (nonZero5 > 0) {
          listed5[s] = 1;
          bestKey5[s] = bKey5;
          bestCount5[s] = bCount5;
          sumHits5[s] = sHits5;
          sumDegree5[s] = sDeg5;
          bestAssigned5[s] = bAssigned5;
        }

        for (let d11 = 0; d11 < 10; d11++) {
          if (valid6[d11] === 0 || buf6BestKey[d11] <= 0) continue;
          const t6 = d11 * 100000 + s;
          listed6[t6] = 1;
          bestAssigned6[t6] = buf6BestAssigned[d11];

          const src = buf6[d11];
          const baseIdx = t6 * 10;
          // Copy and insertion sort descending
          for (let i = 0; i < 10; i++) {
            const val = src[i];
            let j = i - 1;
            while (j >= 0 && keys6[baseIdx + j] < val) {
              keys6[baseIdx + j + 1] = keys6[baseIdx + j];
              j--;
            }
            keys6[baseIdx + j + 1] = val;
          }
        }
      }

      done = target;
      return done >= total;
    }

    function buildTail6Results(limit) {
      const countsByK0 = new Int32Array(KEY_BASE);
      let total6 = 0;
      const maxT6 = done === total ? 1000000 : 1000000;
      for (let t6 = 0; t6 < maxT6; t6++) {
        if (listed6[t6] === 1) {
          total6 += 1;
          countsByK0[keys6[t6 * 10]] += 1;
        }
      }

      if (total6 === 0 || limit <= 0) {
        return { total: total6, items: [] };
      }

      let accum = 0;
      let cutoffK0 = 0;
      for (let k = KEY_BASE - 1; k >= 1; k--) {
        accum += countsByK0[k];
        if (accum >= limit) {
          cutoffK0 = k;
          break;
        }
      }

      const candidates = new Int32Array(accum);
      let ptr = 0;
      for (let t6 = 0; t6 < maxT6; t6++) {
        if (listed6[t6] === 1 && keys6[t6 * 10] >= cutoffK0) {
          candidates[ptr++] = t6;
        }
      }

      const hiArr = new Float64Array(ptr);
      const loArr = new Float64Array(ptr);
      const idxArr = new Int32Array(ptr);
      for (let i = 0; i < ptr; i++) {
        const t6 = candidates[i];
        const b = t6 * 10;
        hiArr[i] =
          (((keys6[b] * KEY_BASE + keys6[b + 1]) * KEY_BASE + keys6[b + 2]) * KEY_BASE +
            keys6[b + 3]) *
            KEY_BASE +
          keys6[b + 4];
        loArr[i] =
          (((keys6[b + 5] * KEY_BASE + keys6[b + 6]) * KEY_BASE + keys6[b + 7]) * KEY_BASE +
            keys6[b + 8]) *
            KEY_BASE +
          keys6[b + 9];
        idxArr[i] = i;
      }

      idxArr.sort((ia, ib) => {
        if (hiArr[ib] !== hiArr[ia]) return hiArr[ib] - hiArr[ia];
        if (loArr[ib] !== loArr[ia]) return loArr[ib] - loArr[ia];
        return candidates[ia] - candidates[ib];
      });

      const items = [];
      let pos = 0;
      while (pos < ptr && pos < limit) {
        const i0 = idxArr[pos];
        const hi = hiArr[i0];
        const lo = loArr[i0];
        let end = pos + 1;
        while (end < ptr && hiArr[idxArr[end]] === hi && loArr[idxArr[end]] === lo) {
          end++;
        }
        const rank = pos + 1;
        const tied = end - pos;
        const takeEnd = Math.min(end, limit);
        for (let p = pos; p < takeEnd; p++) {
          const t6 = candidates[idxArr[p]];
          const tailStr = String(t6).padStart(6, '0');
          const assignedStr = String(bestAssigned6[t6]).padStart(2, '0');
          const b = t6 * 10;
          const kSlice = keys6.subarray(b, b + 10);
          const bestDec = Scoring.decodeKey(kSlice[0]);
          let bestCnt = 1;
          while (bestCnt < 10 && kSlice[bestCnt] === kSlice[0]) bestCnt++;
          let sHits = 0;
          let sDeg = 0;
          for (let m = 0; m < 10; m++) {
            const dec = Scoring.decodeKey(kSlice[m]);
            sHits += dec.hits;
            sDeg += dec.degreeSum;
          }
          items.push({
            rank,
            tied,
            tail: tailStr,
            cardCount: 10,
            bestCard: '223300' + region + assignedStr + tailStr,
            best: bestDec,
            bestCount: bestCnt,
            sumHits: sHits,
            sumDegree: sDeg,
            distribution: formatDistribution(kSlice),
          });
        }
        pos = end;
      }

      return { total: total6, items };
    }

    function buildTail5Results(limit, mode) {
      let total5 = 0;
      for (let s = 0; s < done; s++) {
        if (listed5[s] === 1) total5 += 1;
      }
      if (total5 === 0 || limit <= 0) {
        return { total: total5, items: [] };
      }

      const candidates = new Int32Array(total5);
      let ptr = 0;
      for (let s = 0; s < done; s++) {
        if (listed5[s] === 1) candidates[ptr++] = s;
      }

      const hiArr = new Float64Array(total5);
      const loArr = new Float64Array(total5);
      const idxArr = new Int32Array(total5);

      if (mode === 'best') {
        for (let i = 0; i < total5; i++) {
          const s = candidates[i];
          hiArr[i] = bestKey5[s] * 101 + bestCount5[s];
          loArr[i] = sumHits5[s] * 3201 + sumDegree5[s];
          idxArr[i] = i;
        }
      } else {
        for (let i = 0; i < total5; i++) {
          const s = candidates[i];
          hiArr[i] = sumHits5[s] * 3201 + sumDegree5[s];
          loArr[i] = bestKey5[s];
          idxArr[i] = i;
        }
      }

      idxArr.sort((ia, ib) => {
        if (hiArr[ib] !== hiArr[ia]) return hiArr[ib] - hiArr[ia];
        if (loArr[ib] !== loArr[ia]) return loArr[ib] - loArr[ia];
        return candidates[ia] - candidates[ib];
      });

      const items = [];
      let pos = 0;
      while (pos < total5 && pos < limit) {
        const i0 = idxArr[pos];
        const hi = hiArr[i0];
        const lo = loArr[i0];
        let end = pos + 1;
        while (end < total5 && hiArr[idxArr[end]] === hi && loArr[idxArr[end]] === lo) {
          end++;
        }
        const rank = pos + 1;
        const tied = end - pos;
        const takeEnd = Math.min(end, limit);
        for (let p = pos; p < takeEnd; p++) {
          const s = candidates[idxArr[p]];
          const tailStr = String(s).padStart(5, '0');
          const assignedStr = String(bestAssigned5[s]).padStart(3, '0');
          items.push({
            rank,
            tied,
            tail: tailStr,
            cardCount: 100,
            bestCard: '223300' + region + assignedStr + tailStr,
            best: Scoring.decodeKey(bestKey5[s]),
            bestCount: bestCount5[s],
            sumHits: sumHits5[s],
            sumDegree: sumDegree5[s],
          });
        }
        pos = end;
      }

      return { total: total5, items };
    }

    function results(limit = 20) {
      return {
        degreeCount: scorer.degreeCount,
        templateMatched,
        tail6: buildTail6Results(limit),
        tail5best: buildTail5Results(limit, 'best'),
        tail5group: buildTail5Results(limit, 'group'),
      };
    }

    return {
      total,
      get done() {
        return done;
      },
      step,
      results,
    };
  }

  return { createJob };
});
