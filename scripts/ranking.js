// Full ranking of every legal custom tail (SPEC 6.2 and 8.1). The factory must stay
// self-contained: its source is sent to the background worker with factory.toString().
(function (root, factory) {
  const Scoring =
    typeof module === 'object' && module.exports ? require('./scoring.js') : root.BocScoring;
  const api = factory(Scoring);
  api.factory = factory;
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BocRanking = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Scoring) {
  'use strict';

  const DOUBLE = [0, 2, 4, 6, 8, 1, 3, 5, 7, 9]; // digit sum of 2 * d
  const UNDOUBLE = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9]; // inverse of DOUBLE
  const BIN = '223300';
  const BIN_SUM = 15; // Luhn weighted sum of 223300
  const TAILS5 = 100000;
  const TAILS6 = 1000000;
  const KEY_BASE = 1024; // every card key is below this

  function createJob(options) {
    const region = options && options.region;
    if (typeof region !== 'string' || !/^\d{2}$/.test(region)) {
      throw new Error('地区位必须为 2 位数字');
    }
    const preferences = options.preferences || {};
    const excluded = options.excluded || [];
    const rules = options.rules || {};
    const scorer = Scoring.compileScorer(preferences, excluded);
    const hasTemplate = Boolean(preferences.template);
    const forbidSequential = Boolean(rules.forbidSequential);
    const minSequentialRun = rules.minSequentialRun || 4;
    const banned = new Uint8Array(10);
    excluded.forEach((digit) => (banned[Number(digit)] = 1));
    const regionSum = BIN_SUM + DOUBLE[Number(region[0])] + Number(region[1]);

    // Aggregates indexed by the numeric value of the tail. A 6-digit tail keeps its
    // ten card keys, best first, packed five to a number.
    const top6 = new Float64Array(TAILS6);
    const low6 = new Float64Array(TAILS6);
    const assigned6 = new Uint8Array(TAILS6); // digits 9-10 of the best card
    const best5 = new Uint16Array(TAILS5);
    const bestCount5 = new Uint8Array(TAILS5);
    const hits5 = new Uint16Array(TAILS5);
    const degree5 = new Uint16Array(TAILS5);
    const assigned5 = new Uint16Array(TAILS5); // digits 9-11 of the best card

    // Tails with identical ranking criteria share a group, so only groups get sorted.
    const groups6 = { total: 0, map: new Map(), list: [] };
    const groups5best = { total: 0, map: new Map(), list: [] };
    const groups5group = { total: 0, map: new Map(), list: [] };
    let templateMatched = false;
    let done = 0;

    const digits = new Uint8Array(8); // card digits 9-16
    const keys = new Uint16Array(100); // per digit 11: ten keys, kept in descending order
    const counts = new Uint8Array(10);
    const firstAssigned = new Uint8Array(10);

    // Bank rules and exclusions for digits[from..7].
    function tailAllowed(from) {
      let same = 1;
      let run = 1;
      let direction = 0;
      for (let i = from; i < 8; i++) {
        if (banned[digits[i]]) return false;
        if (i === from) continue;
        const delta = digits[i] - digits[i - 1];
        same = delta === 0 ? same + 1 : 1;
        if (same >= 3) return false;
        if (delta === 1 || delta === -1) {
          run = delta === direction ? run + 1 : 2;
          direction = delta;
        } else {
          run = 1;
          direction = 0;
        }
        if (forbidSequential && run >= minSequentialRun) return false;
      }
      return true;
    }

    function addToGroup(store, outer, inner, tail, bucketCount, bucket) {
      let byInner = store.map.get(outer);
      if (byInner === undefined) {
        byInner = new Map();
        store.map.set(outer, byInner);
      }
      let group = byInner.get(inner);
      if (group === undefined) {
        const buckets = [];
        for (let i = 0; i < bucketCount; i++) buckets.push([]);
        group = { outer, inner, count: 0, buckets };
        byInner.set(inner, group);
        store.list.push(group);
      }
      group.buckets[bucket].push(tail);
      group.count += 1;
      store.total += 1;
    }

    function processTail5(s) {
      let rest = s;
      for (let i = 7; i >= 3; i--) {
        digits[i] = rest % 10;
        rest = (rest - digits[i]) / 10;
      }
      // A rejected 5-digit tail also rejects every 6-digit tail ending in it.
      if (!tailAllowed(3)) return;

      const fixed =
        regionSum + digits[3] + DOUBLE[digits[4]] + digits[5] + DOUBLE[digits[6]] + digits[7];
      let best = 0;
      let bestCount = 0;
      let bestAssigned = 0;
      let sumHits = 0;
      let sumDegree = 0;
      counts.fill(0);

      for (let d9 = 0; d9 <= 9; d9++) {
        digits[0] = d9;
        for (let d10 = 0; d10 <= 9; d10++) {
          digits[1] = d10;
          const d11 = UNDOUBLE[(10 - ((fixed + DOUBLE[d9] + d10) % 10)) % 10];
          digits[2] = d11;
          const key = scorer.scoreDigits(digits);
          if (hasTemplate && !templateMatched && scorer.matchesTemplate(digits)) {
            templateMatched = true;
          }

          if (key > best) {
            best = key;
            bestCount = 1;
            bestAssigned = d9 * 100 + d10 * 10 + d11;
          } else if (key === best) {
            bestCount += 1;
          }
          if (key !== 0) {
            const degree = (key - 1) % 100;
            sumDegree += degree;
            sumHits += (key - 1 - degree) / 100;
          }

          // Insert into the 6-digit tail d11 + s. Ties keep the earlier (smaller) digits 9-10.
          const base = d11 * 10;
          let at = counts[d11];
          if (at === 0 || key > keys[base]) firstAssigned[d11] = d9 * 10 + d10;
          while (at > 0 && keys[base + at - 1] < key) {
            keys[base + at] = keys[base + at - 1];
            at -= 1;
          }
          keys[base + at] = key;
          counts[d11] += 1;
        }
      }

      if (best !== 0) {
        best5[s] = best;
        bestCount5[s] = bestCount;
        hits5[s] = sumHits;
        degree5[s] = sumDegree;
        assigned5[s] = bestAssigned;
        // best: best key, count of best cards, total hits, total degree.
        addToGroup(
          groups5best,
          best * 128 + bestCount,
          sumHits * 4096 + sumDegree,
          s,
          1,
          0
        );
        // group: total hits, total degree, best key.
        addToGroup(groups5group, sumHits * 4096 + sumDegree, best, s, 1, 0);
      }

      for (let d11 = 0; d11 <= 9; d11++) {
        digits[2] = d11;
        if (!tailAllowed(2)) continue;
        const base = d11 * 10;
        if (keys[base] === 0) continue;
        let top = 0;
        let low = 0;
        for (let i = 0; i < 5; i++) {
          top = top * KEY_BASE + keys[base + i];
          low = low * KEY_BASE + keys[base + 5 + i];
        }
        const tail = d11 * TAILS5 + s;
        top6[tail] = top;
        low6[tail] = low;
        assigned6[tail] = firstAssigned[d11];
        // Buckets by first digit keep each group in ascending tail order.
        addToGroup(groups6, top, low, tail, 10, d11);
      }
    }

    function step(count) {
      const end = Math.min(TAILS5, done + count);
      while (done < end) {
        processTail5(done);
        done += 1;
        job.done = done;
      }
      return done === TAILS5;
    }

    function takeTop(store, limit, build) {
      store.list.sort((a, b) => b.outer - a.outer || b.inner - a.inner);
      const items = [];
      let rank = 1;
      for (let g = 0; g < store.list.length && items.length < limit; g++) {
        const group = store.list[g];
        for (let b = 0; b < group.buckets.length && items.length < limit; b++) {
          const bucket = group.buckets[b];
          for (let i = 0; i < bucket.length && items.length < limit; i++) {
            items.push(build(bucket[i], rank, group.count));
          }
        }
        rank += group.count;
      }
      return { total: store.total, items };
    }

    function build6(index, rank, tied) {
      const tail = String(index).padStart(6, '0');
      const keyList = [];
      [top6[index], low6[index]].forEach((packed) => {
        for (let i = 4; i >= 0; i--) {
          keyList.push(Math.floor(packed / Math.pow(KEY_BASE, i)) % KEY_BASE);
        }
      });
      const distribution = [];
      let sumHits = 0;
      let sumDegree = 0;
      keyList.forEach((key, i) => {
        const score = Scoring.decodeKey(key);
        sumHits += score.hits;
        sumDegree += score.degreeSum;
        if (i > 0 && keyList[i - 1] === key) distribution[distribution.length - 1].count += 1;
        else distribution.push(Object.assign(score, { count: 1 }));
      });
      return {
        rank,
        tied,
        tail,
        cardCount: 10,
        bestCard: BIN + region + String(assigned6[index]).padStart(2, '0') + tail,
        best: Scoring.decodeKey(keyList[0]),
        bestCount: distribution[0].count,
        sumHits,
        sumDegree,
        distribution,
      };
    }

    function build5(index, rank, tied) {
      const tail = String(index).padStart(5, '0');
      return {
        rank,
        tied,
        tail,
        cardCount: 100,
        bestCard: BIN + region + String(assigned5[index]).padStart(3, '0') + tail,
        best: Scoring.decodeKey(best5[index]),
        bestCount: bestCount5[index],
        sumHits: hits5[index],
        sumDegree: degree5[index],
      };
    }

    function results(limit) {
      return {
        degreeCount: scorer.degreeCount,
        templateMatched: hasTemplate ? templateMatched : null,
        tail6: takeTop(groups6, limit, build6),
        tail5best: takeTop(groups5best, limit, build5),
        tail5group: takeTop(groups5group, limit, build5),
      };
    }

    const job = { total: TAILS5, done: 0, step, results };
    return job;
  }

  return { createJob };
});
