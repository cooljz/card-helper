(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BocPreferences = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TEMPLATES = [
    'ABAB',
    'AABB',
    'ABCABC',
    'ABCDABCD',
    'ABABABAB',
    'AABBAABB',
    'ABABCDCD',
    'AABBCCDD',
  ];

  const PRESETS = {
    lucky86: {
      digits: ['6', '8'],
      singleRepeat: true,
      straight: false,
      palindrome: false,
      identical: 4,
      template: null,
      substring: '',
    },
    geek01: {
      digits: ['0', '1'],
      singleRepeat: false,
      straight: false,
      palindrome: false,
      identical: 4,
      template: 'ABAB',
      substring: '',
    },
    sub520: {
      digits: ['7'],
      singleRepeat: false,
      straight: false,
      palindrome: false,
      identical: 4,
      template: null,
      substring: '520',
    },
  };

  const ALL_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

  function clonePreferences(p) {
    return {
      digits: p.digits.slice(),
      singleRepeat: Boolean(p.singleRepeat),
      straight: Boolean(p.straight),
      palindrome: Boolean(p.palindrome),
      identical: p.identical,
      template: p.template,
      substring: p.substring,
    };
  }

  function cloneState(s) {
    return {
      region: s.region,
      preferences: clonePreferences(s.preferences),
      excluded: s.excluded.slice(),
      cardHead: Boolean(s.cardHead),
      sort5: s.sort5,
    };
  }

  function emptyPreferences() {
    return {
      digits: [],
      singleRepeat: false,
      straight: false,
      palindrome: false,
      identical: null,
      template: null,
      substring: '',
    };
  }

  function createDefaultState() {
    return {
      region: '01',
      preferences: clonePreferences(PRESETS.lucky86),
      excluded: [],
      cardHead: false,
      sort5: 'best',
    };
  }

  function hasPreferences(preferences) {
    if (!preferences) return false;
    return Boolean(
      (preferences.digits && preferences.digits.length > 0) ||
        preferences.singleRepeat ||
        preferences.straight ||
        preferences.palindrome ||
        preferences.identical !== null ||
        preferences.template !== null ||
        (preferences.substring && preferences.substring.length > 0)
    );
  }

  function normalizeTemplate(text) {
    if (typeof text !== 'string') return null;
    const upper = text.trim().toUpperCase();
    return /^[A-Z]{4,8}$/.test(upper) ? upper : null;
  }

  function preferencesEqual(a, b) {
    if (!a || !b) return false;
    if (a.singleRepeat !== b.singleRepeat) return false;
    if (a.straight !== b.straight) return false;
    if (a.palindrome !== b.palindrome) return false;
    if (a.identical !== b.identical) return false;
    if (a.template !== b.template) return false;
    if (a.substring !== b.substring) return false;
    if (a.digits.length !== b.digits.length) return false;
    for (let i = 0; i < a.digits.length; i++) {
      if (a.digits[i] !== b.digits[i]) return false;
    }
    return true;
  }

  function activePreset(state) {
    if (!state || !state.preferences) return null;
    const keys = Object.keys(PRESETS);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (preferencesEqual(state.preferences, PRESETS[k])) {
        return k;
      }
    }
    return null;
  }

  function sortUniqueDigits(arr) {
    return Array.from(new Set(arr)).sort();
  }

  function deriveCardHead(region) {
    const head = '223300' + region;
    const present = new Set(head.split(''));
    const digits = ALL_DIGITS.filter((d) => present.has(d));
    const excluded = ALL_DIGITS.filter((d) => !present.has(d));
    return { digits, excluded };
  }

  function isValidDigit(d) {
    return typeof d === 'string' && /^[0-9]$/.test(d);
  }

  function reduce(state, action) {
    if (!action || typeof action.type !== 'string') return state;

    switch (action.type) {
      case 'toggleDigit': {
        const d = String(action.digit);
        if (!isValidDigit(d)) return state;
        const next = cloneState(state);
        const idx = next.preferences.digits.indexOf(d);
        if (idx >= 0) {
          next.preferences.digits.splice(idx, 1);
        } else {
          next.preferences.digits = sortUniqueDigits(next.preferences.digits.concat(d));
          next.excluded = next.excluded.filter((x) => x !== d);
        }
        next.cardHead = false;
        return next;
      }

      case 'toggleExcluded': {
        const d = String(action.digit);
        if (!isValidDigit(d)) return state;
        const next = cloneState(state);
        const idx = next.excluded.indexOf(d);
        if (idx >= 0) {
          next.excluded.splice(idx, 1);
        } else {
          next.excluded = sortUniqueDigits(next.excluded.concat(d));
          next.preferences.digits = next.preferences.digits.filter((x) => x !== d);
        }
        next.cardHead = false;
        return next;
      }

      case 'clearDigits': {
        const next = cloneState(state);
        next.preferences.digits = [];
        next.cardHead = false;
        return next;
      }

      case 'addExcluded': {
        const raw = String(action.digits || '').replace(/\D/g, '');
        if (!raw) return state;
        const toAdd = raw.split('');
        const exclSet = new Set(state.excluded);
        const digSet = new Set(state.preferences.digits);
        let changed = false;
        for (let i = 0; i < toAdd.length; i++) {
          const d = toAdd[i];
          if (!exclSet.has(d)) {
            exclSet.add(d);
            changed = true;
          }
          if (digSet.has(d)) {
            digSet.delete(d);
            changed = true;
          }
        }
        if (!changed) return state;
        const next = cloneState(state);
        next.excluded = Array.from(exclSet).sort();
        next.preferences.digits = Array.from(digSet).sort();
        next.cardHead = false;
        return next;
      }

      case 'removeExcluded': {
        const d = String(action.digit);
        if (!isValidDigit(d)) return state;
        if (state.excluded.indexOf(d) < 0) return state;
        const next = cloneState(state);
        next.excluded = next.excluded.filter((x) => x !== d);
        next.cardHead = false;
        return next;
      }

      case 'setFlag': {
        const key = action.key;
        if (key !== 'singleRepeat' && key !== 'straight' && key !== 'palindrome') {
          return state;
        }
        const val = Boolean(action.value);
        if (state.preferences[key] === val) return state;
        const next = cloneState(state);
        next.preferences[key] = val;
        return next;
      }

      case 'setIdentical': {
        const val = action.value === null ? null : action.value;
        if (val !== null && val !== 3 && val !== 4 && val !== 5) {
          return state;
        }
        if (state.preferences.identical === val) return state;
        const next = cloneState(state);
        next.preferences.identical = val;
        return next;
      }

      case 'setTemplate': {
        const norm = action.value === null ? null : normalizeTemplate(action.value);
        if (state.preferences.template === norm) return state;
        const next = cloneState(state);
        next.preferences.template = norm;
        return next;
      }

      case 'setSubstring': {
        const sub = String(action.value || '').replace(/\D/g, '').slice(0, 8);
        if (state.preferences.substring === sub) return state;
        const next = cloneState(state);
        next.preferences.substring = sub;
        return next;
      }

      case 'applyPreset': {
        const preset = PRESETS[action.preset];
        if (!preset) return state;
        const next = cloneState(state);
        next.preferences = clonePreferences(preset);
        const presetDigits = new Set(preset.digits);
        next.excluded = next.excluded.filter((d) => !presetDigits.has(d));
        next.cardHead = false;
        return next;
      }

      case 'toggleCardHead': {
        if (state.cardHead) {
          const next = cloneState(state);
          next.cardHead = false;
          return next;
        }
        if (!/^\d{2}$/.test(state.region)) {
          return state;
        }
        const derived = deriveCardHead(state.region);
        const next = cloneState(state);
        next.preferences.digits = derived.digits;
        next.excluded = derived.excluded;
        next.cardHead = true;
        return next;
      }

      case 'setRegion': {
        const reg = String(action.region || '').replace(/\D/g, '').slice(0, 2);
        if (reg === state.region) return state;
        const next = cloneState(state);
        next.region = reg;
        if (next.cardHead && /^\d{2}$/.test(reg)) {
          const derived = deriveCardHead(reg);
          next.preferences.digits = derived.digits;
          next.excluded = derived.excluded;
        }
        return next;
      }

      case 'setSort5': {
        if (action.value !== 'best' && action.value !== 'group') return state;
        if (state.sort5 === action.value) return state;
        const next = cloneState(state);
        next.sort5 = action.value;
        return next;
      }

      case 'clearPreferences': {
        const next = cloneState(state);
        next.preferences = emptyPreferences();
        next.cardHead = false;
        return next;
      }

      default:
        return state;
    }
  }

  // ========================
  // Constraint Solver for 8-digit Compatibility
  // ========================

  function getPlacements(item) {
    const placements = [];
    if (!item || !item.kind) return placements;

    if (item.kind === 'identical') {
      const n = item.n;
      for (let start = 0; start <= 8 - n; start++) {
        const eq = [];
        for (let k = 1; k < n; k++) {
          eq.push([start, start + k]);
        }
        placements.push({ eq, neq: [], fixed: [], diffs: [] });
      }
      return placements;
    }

    if (item.kind === 'template') {
      const t = item.t;
      const len = t.length;
      for (let start = 0; start <= 8 - len; start++) {
        const eq = [];
        const neq = [];
        const firstPos = {};
        const letters = [];
        for (let i = 0; i < len; i++) {
          const ch = t[i];
          if (firstPos[ch] !== undefined) {
            eq.push([start + firstPos[ch], start + i]);
          } else {
            firstPos[ch] = i;
            letters.push(start + i);
          }
        }
        for (let i = 0; i < letters.length; i++) {
          for (let j = i + 1; j < letters.length; j++) {
            neq.push([letters[i], letters[j]]);
          }
        }
        placements.push({ eq, neq, fixed: [], diffs: [] });
      }
      return placements;
    }

    if (item.kind === 'straight') {
      for (let start = 0; start <= 5; start++) {
        placements.push({
          eq: [],
          neq: [],
          fixed: [],
          diffs: [
            [start, start + 1, 1],
            [start + 1, start + 2, 1],
          ],
        });
        placements.push({
          eq: [],
          neq: [],
          fixed: [],
          diffs: [
            [start, start + 1, -1],
            [start + 1, start + 2, -1],
          ],
        });
      }
      return placements;
    }

    if (item.kind === 'palindrome') {
      for (let len = 4; len <= 8; len++) {
        const half = Math.floor((len - 1) / 2);
        for (let start = 0; start <= 8 - len; start++) {
          const eq = [];
          for (let k = 0; k < Math.floor(len / 2); k++) {
            eq.push([start + k, start + len - 1 - k]);
          }
          for (let m = 1; m <= half; m++) {
            placements.push({
              eq,
              neq: [[start, start + m]],
              fixed: [],
              diffs: [],
            });
          }
        }
      }
      return placements;
    }

    if (item.kind === 'substring') {
      const s = item.s;
      if (!s || s.length === 0 || s.length > 8) return placements;
      for (let start = 0; start <= 8 - s.length; start++) {
        const fixed = [];
        for (let k = 0; k < s.length; k++) {
          fixed.push([start + k, Number(s[k])]);
        }
        placements.push({ eq: [], neq: [], fixed, diffs: [] });
      }
      return placements;
    }

    return placements;
  }

  function solvePlacements(chosen) {
    const parent = [0, 1, 2, 3, 4, 5, 6, 7];
    function find(x) {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    }
    function union(a, b) {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) {
        if (ra < rb) parent[rb] = ra;
        else parent[ra] = rb;
      }
    }

    for (let p = 0; p < chosen.length; p++) {
      const eq = chosen[p].eq;
      for (let i = 0; i < eq.length; i++) {
        union(eq[i][0], eq[i][1]);
      }
    }

    const fixedVal = new Array(8).fill(-1);
    for (let p = 0; p < chosen.length; p++) {
      const fx = chosen[p].fixed;
      for (let i = 0; i < fx.length; i++) {
        const r = find(fx[i][0]);
        const v = fx[i][1];
        if (fixedVal[r] !== -1 && fixedVal[r] !== v) {
          return false;
        }
        fixedVal[r] = v;
      }
    }

    const neqAdj = Array.from({ length: 8 }, () => []);
    for (let p = 0; p < chosen.length; p++) {
      const neq = chosen[p].neq;
      for (let i = 0; i < neq.length; i++) {
        const ra = find(neq[i][0]);
        const rb = find(neq[i][1]);
        if (ra === rb) return false;
        if (fixedVal[ra] !== -1 && fixedVal[ra] === fixedVal[rb]) return false;
        neqAdj[ra].push(rb);
        neqAdj[rb].push(ra);
      }
    }

    const diffAdj = Array.from({ length: 8 }, () => []);
    for (let p = 0; p < chosen.length; p++) {
      const diffs = chosen[p].diffs;
      for (let i = 0; i < diffs.length; i++) {
        const ra = find(diffs[i][0]);
        const rb = find(diffs[i][1]);
        const d = diffs[i][2];
        if (ra === rb) return false;
        diffAdj[ra].push([rb, d]);
        diffAdj[rb].push([ra, -d]);
      }
    }

    const roots = [];
    for (let i = 0; i < 8; i++) {
      if (find(i) === i) roots.push(i);
    }

    // Order roots: fixed first, then most constrained
    roots.sort((a, b) => {
      const fa = fixedVal[a] !== -1 ? 0 : 1;
      const fb = fixedVal[b] !== -1 ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return diffAdj[b].length + neqAdj[b].length - (diffAdj[a].length + neqAdj[a].length);
    });

    const val = new Array(8).fill(-1);
    for (let i = 0; i < roots.length; i++) {
      const r = roots[i];
      if (fixedVal[r] !== -1) {
        val[r] = fixedVal[r];
      }
    }

    // Validate pre-assigned fixed values against diffAdj
    for (let i = 0; i < roots.length; i++) {
      const r = roots[i];
      if (val[r] === -1) continue;
      for (let j = 0; j < diffAdj[r].length; j++) {
        const [nb, d] = diffAdj[r][j];
        if (val[nb] !== -1 && val[nb] !== val[r] + d) return false;
      }
    }

    const unfixed = roots.filter((r) => val[r] === -1);

    function assign(idx) {
      if (idx === unfixed.length) return true;
      const r = unfixed[idx];
      for (let digit = 0; digit <= 9; digit++) {
        let ok = true;
        const neqs = neqAdj[r];
        for (let j = 0; j < neqs.length; j++) {
          if (val[neqs[j]] === digit) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;

        const diffs = diffAdj[r];
        for (let j = 0; j < diffs.length; j++) {
          const nb = diffs[j][0];
          const d = diffs[j][1];
          const expected = digit + d;
          if (expected < 0 || expected > 9) {
            ok = false;
            break;
          }
          if (val[nb] !== -1 && val[nb] !== expected) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;

        val[r] = digit;
        if (assign(idx + 1)) return true;
        val[r] = -1;
      }
      return false;
    }

    return assign(0);
  }

  function areItemsJointlySatisfiable(items) {
    if (!items || items.length === 0) return true;
    const allPlacements = items.map(getPlacements);
    for (let i = 0; i < allPlacements.length; i++) {
      if (allPlacements[i].length === 0) return false;
    }

    const chosen = new Array(items.length);
    function search(idx) {
      if (idx === items.length) {
        return solvePlacements(chosen);
      }
      const list = allPlacements[idx];
      for (let i = 0; i < list.length; i++) {
        chosen[idx] = list[i];
        if (search(idx + 1)) return true;
      }
      return false;
    }
    return search(0);
  }

  function isCompatible(a, b) {
    return areItemsJointlySatisfiable([a, b]);
  }

  function extractStructuralItems(preferences) {
    const items = [];
    if (!preferences) return items;
    if (preferences.identical !== null && preferences.identical !== undefined) {
      items.push({ kind: 'identical', n: preferences.identical });
    }
    if (preferences.template) {
      items.push({ kind: 'template', t: preferences.template });
    }
    if (preferences.straight) {
      items.push({ kind: 'straight' });
    }
    if (preferences.palindrome) {
      items.push({ kind: 'palindrome' });
    }
    if (preferences.substring && preferences.substring.length > 0) {
      items.push({ kind: 'substring', s: preferences.substring });
    }
    return items;
  }

  function isSatisfiable(preferences) {
    const items = extractStructuralItems(preferences);
    return areItemsJointlySatisfiable(items);
  }

  function findConflicts(preferences, excluded) {
    const conflicts = [];
    const items = extractStructuralItems(preferences);
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        if (!isCompatible(items[i], items[j])) {
          conflicts.push({ a: items[i], b: items[j] });
        }
      }
    }

    if (preferences && preferences.substring && Array.isArray(excluded) && excluded.length > 0) {
      const subItem = { kind: 'substring', s: preferences.substring };
      for (let i = 0; i < excluded.length; i++) {
        const d = excluded[i];
        if (preferences.substring.includes(d)) {
          conflicts.push({ a: subItem, b: { kind: 'excluded', digit: d } });
        }
      }
    }

    return conflicts;
  }

  // ========================
  // Persistence
  // ========================

  function serialize(state) {
    return JSON.stringify({
      v: 1,
      region: state.region,
      preferences: state.preferences,
      excluded: state.excluded,
      cardHead: state.cardHead,
      sort5: state.sort5,
    });
  }

  function isValidDigitsArray(arr) {
    if (!Array.isArray(arr)) return false;
    const seen = new Set();
    for (let i = 0; i < arr.length; i++) {
      const d = arr[i];
      if (!isValidDigit(d) || seen.has(d)) return false;
      if (i > 0 && arr[i - 1] >= d) return false;
      seen.add(d);
    }
    return true;
  }

  function deserialize(text) {
    if (typeof text !== 'string' || !text) {
      return createDefaultState();
    }
    let obj;
    try {
      obj = JSON.parse(text);
    } catch (_err) {
      return createDefaultState();
    }

    if (!obj || typeof obj !== 'object' || obj.v !== 1) {
      return createDefaultState();
    }
    if (typeof obj.region !== 'string' || !/^\d{0,2}$/.test(obj.region)) {
      return createDefaultState();
    }
    if (typeof obj.cardHead !== 'boolean') {
      return createDefaultState();
    }
    if (obj.sort5 !== 'best' && obj.sort5 !== 'group') {
      return createDefaultState();
    }
    if (!isValidDigitsArray(obj.excluded)) {
      return createDefaultState();
    }

    const p = obj.preferences;
    if (!p || typeof p !== 'object') {
      return createDefaultState();
    }
    if (!isValidDigitsArray(p.digits)) {
      return createDefaultState();
    }
    if (
      typeof p.singleRepeat !== 'boolean' ||
      typeof p.straight !== 'boolean' ||
      typeof p.palindrome !== 'boolean'
    ) {
      return createDefaultState();
    }
    if (p.identical !== null && p.identical !== 3 && p.identical !== 4 && p.identical !== 5) {
      return createDefaultState();
    }
    if (p.template !== null && normalizeTemplate(p.template) !== p.template) {
      return createDefaultState();
    }
    if (typeof p.substring !== 'string' || !/^\d{0,8}$/.test(p.substring)) {
      return createDefaultState();
    }

    // Invariant 1: digits and excluded must be disjoint
    const exclSet = new Set(obj.excluded);
    for (let i = 0; i < p.digits.length; i++) {
      if (exclSet.has(p.digits[i])) {
        return createDefaultState();
      }
    }

    const result = {
      region: obj.region,
      preferences: clonePreferences(p),
      excluded: obj.excluded.slice(),
      cardHead: obj.cardHead,
      sort5: obj.sort5,
    };

    if (result.cardHead && /^\d{2}$/.test(result.region)) {
      const derived = deriveCardHead(result.region);
      result.preferences.digits = derived.digits;
      result.excluded = derived.excluded;
    }

    return result;
  }

  return {
    TEMPLATES,
    PRESETS,
    emptyPreferences,
    createDefaultState,
    hasPreferences,
    normalizeTemplate,
    activePreset,
    reduce,
    isCompatible,
    isSatisfiable,
    findConflicts,
    serialize,
    deserialize,
  };
});
