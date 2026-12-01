(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BocPreferences = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BIN_PREFIX = '223300';
  const ALL_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const WINDOW = 8; // preferences apply to card digits 9-16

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

  function preset(fields) {
    const preferences = Object.assign(emptyPreferences(), fields);
    Object.freeze(preferences.digits);
    return Object.freeze(preferences);
  }

  // Ordered as shown on the page.
  const PRESETS = Object.freeze({
    lucky86: preset({ digits: ['6', '8'], singleRepeat: true, identical: 4 }),
    geek01: preset({ digits: ['0', '1'], identical: 4, template: 'ABAB' }),
    sub520: preset({ digits: ['7'], identical: 4, substring: '520' }),
  });

  function copyPreferences(preferences) {
    return Object.assign({}, preferences, { digits: preferences.digits.slice() });
  }

  function createDefaultState() {
    return {
      region: '01',
      preferences: copyPreferences(PRESETS.lucky86),
      excluded: [],
      cardHead: false,
      sort5: 'best',
    };
  }

  function hasPreferences(p) {
    return Boolean(
      p.digits.length ||
        p.singleRepeat ||
        p.straight ||
        p.palindrome ||
        p.identical ||
        p.template ||
        p.substring
    );
  }

  function normalizeTemplate(text) {
    if (typeof text !== 'string') return null;
    // Check ASCII letters before upper-casing: some non-ASCII characters upper-case to A-Z.
    return /^[A-Za-z]{4,8}$/.test(text) ? text.toUpperCase() : null;
  }

  function sameList(a, b) {
    return a.length === b.length && a.every((value, i) => value === b[i]);
  }

  function activePreset(state) {
    const p = state.preferences;
    const key = Object.keys(PRESETS).find((name) => {
      const q = PRESETS[name];
      return (
        sameList(p.digits, q.digits) &&
        ['singleRepeat', 'straight', 'palindrome', 'identical', 'template', 'substring'].every(
          (field) => p[field] === q[field]
        )
      );
    });
    return key || null;
  }

  function isDigit(value) {
    return typeof value === 'string' && /^\d$/.test(value);
  }

  function sortedUnique(list) {
    return Array.from(new Set(list)).sort();
  }

  function without(list, values) {
    return list.filter((item) => !values.includes(item));
  }

  // "沿用卡头": prefer the digits of positions 1-8 and exclude every other digit.
  function deriveCardHead(region) {
    const digits = sortedUnique((BIN_PREFIX + region).split(''));
    return { digits, excluded: without(ALL_DIGITS, digits) };
  }

  function applyCardHead(state) {
    const head = deriveCardHead(state.region);
    return Object.assign({}, state, {
      preferences: Object.assign({}, state.preferences, { digits: head.digits }),
      excluded: head.excluded,
      cardHead: true,
    });
  }

  // A manual digit edit leaves card-head mode, but only if something really changed.
  function withDigitLists(state, digits, excluded) {
    const nextDigits = sortedUnique(digits);
    const nextExcluded = sortedUnique(excluded);
    if (sameList(nextDigits, state.preferences.digits) && sameList(nextExcluded, state.excluded)) {
      return state;
    }
    return Object.assign({}, state, {
      preferences: Object.assign({}, state.preferences, { digits: nextDigits }),
      excluded: nextExcluded,
      cardHead: false,
    });
  }

  function withPreference(state, key, value) {
    if (state.preferences[key] === value) return state;
    return Object.assign({}, state, {
      preferences: Object.assign({}, state.preferences, { [key]: value }),
    });
  }

  function reduce(state, action) {
    if (!action) return state;
    const digits = state.preferences.digits;
    const excluded = state.excluded;

    switch (action.type) {
      case 'toggleDigit': {
        const d = action.digit;
        if (!isDigit(d)) return state;
        return digits.includes(d)
          ? withDigitLists(state, without(digits, [d]), excluded)
          : withDigitLists(state, digits.concat(d), without(excluded, [d]));
      }
      case 'toggleExcluded': {
        const d = action.digit;
        if (!isDigit(d)) return state;
        return excluded.includes(d)
          ? withDigitLists(state, digits, without(excluded, [d]))
          : withDigitLists(state, without(digits, [d]), excluded.concat(d));
      }
      case 'clearDigits':
        if (!digits.length && !state.cardHead) return state;
        return Object.assign({}, state, {
          preferences: Object.assign({}, state.preferences, { digits: [] }),
          cardHead: false,
        });
      case 'addExcluded': {
        if (typeof action.digits !== 'string') return state;
        const added = action.digits.split('').filter(isDigit);
        return withDigitLists(state, without(digits, added), excluded.concat(added));
      }
      case 'removeExcluded':
        if (!excluded.includes(action.digit)) return state;
        return withDigitLists(state, digits, without(excluded, [action.digit]));
      case 'setFlag':
        if (!['singleRepeat', 'straight', 'palindrome'].includes(action.key)) return state;
        if (typeof action.value !== 'boolean') return state;
        return withPreference(state, action.key, action.value);
      case 'setIdentical':
        if (![null, 3, 4, 5].includes(action.value)) return state;
        return withPreference(state, 'identical', action.value);
      case 'setTemplate':
        return withPreference(state, 'template', normalizeTemplate(action.value));
      case 'setSubstring':
        if (typeof action.value !== 'string') return state;
        return withPreference(state, 'substring', action.value.replace(/\D/g, '').slice(0, WINDOW));
      case 'applyPreset': {
        if (!Object.prototype.hasOwnProperty.call(PRESETS, action.preset)) return state;
        const preferences = copyPreferences(PRESETS[action.preset]);
        return Object.assign({}, state, {
          preferences,
          excluded: without(excluded, preferences.digits),
          cardHead: false,
        });
      }
      case 'toggleCardHead':
        if (state.cardHead) return Object.assign({}, state, { cardHead: false });
        return state.region.length === 2 ? applyCardHead(state) : state;
      case 'setRegion': {
        if (typeof action.region !== 'string') return state;
        const region = action.region.replace(/\D/g, '').slice(0, 2);
        if (region === state.region) return state;
        const next = Object.assign({}, state, { region });
        return next.cardHead && region.length === 2 ? applyCardHead(next) : next;
      }
      case 'setSort5':
        if (action.value !== 'best' && action.value !== 'group') return state;
        return action.value === state.sort5 ? state : Object.assign({}, state, { sort5: action.value });
      case 'clearPreferences':
        if (!hasPreferences(state.preferences) && !state.cardHead) return state;
        return Object.assign({}, state, { preferences: emptyPreferences(), cardHead: false });
      default:
        return state;
    }
  }

  // ---------------------------------------------------------------------------
  // Conflict detection
  //
  // Each structural item is turned into the list of ways it can sit inside an
  // 8-digit window. A placement is a list of constraints over positions 0-7;
  // items are compatible when one placement per item can be satisfied together.
  // ---------------------------------------------------------------------------

  const same = (i, j) => ({ type: 'same', i, j });
  const diff = (i, j) => ({ type: 'diff', i, j });
  const fixed = (i, v) => ({ type: 'fixed', i, v });
  const step = (i, j, by) => ({ type: 'step', i, j, by }); // d[j] = d[i] + by, no wrap

  function offsets(length) {
    const list = [];
    for (let at = 0; at + length <= WINDOW; at++) list.push(at);
    return list;
  }

  function templatePlacements(template) {
    return offsets(template.length).map((at) => {
      const constraints = [];
      for (let i = 0; i < template.length; i++) {
        for (let j = i + 1; j < template.length; j++) {
          const relation = template[i] === template[j] ? same : diff;
          constraints.push(relation(at + i, at + j));
        }
      }
      return constraints;
    });
  }

  function palindromePlacements() {
    const list = [];
    // A palindrome counts when its length is >= 4 and its digits are not all identical,
    // expressed as "some position differs from the first one".
    for (let length = 4; length <= WINDOW; length++) {
      offsets(length).forEach((at) => {
        const mirror = [];
        for (let i = 0; i < Math.floor(length / 2); i++) mirror.push(same(at + i, at + length - 1 - i));
        for (let other = 1; other < length; other++) {
          list.push(mirror.concat(diff(at, at + other)));
        }
      });
    }
    return list;
  }

  function placements(item) {
    switch (item.kind) {
      case 'identical':
        return offsets(item.n).map((at) => {
          const constraints = [];
          for (let i = 1; i < item.n; i++) constraints.push(same(at, at + i));
          return constraints;
        });
      case 'template':
        return templatePlacements(item.t);
      case 'straight': {
        const list = [];
        offsets(3).forEach((at) => {
          [1, -1].forEach((by) => list.push([step(at, at + 1, by), step(at + 1, at + 2, by)]));
        });
        return list;
      }
      case 'palindrome':
        return palindromePlacements();
      case 'substring':
        return offsets(item.s.length).map((at) =>
          item.s.split('').map((ch, i) => fixed(at + i, Number(ch)))
        );
      default:
        return [];
    }
  }

  // Backtracking over the 8 positions. Only positions named by a constraint are assigned.
  function solvable(constraints) {
    const checks = Array.from({ length: WINDOW }, () => []);
    const used = new Array(WINDOW).fill(false);
    for (const c of constraints) {
      const last = c.type === 'fixed' ? c.i : Math.max(c.i, c.j);
      used[c.i] = true;
      used[last] = true;
      checks[last].push(c);
    }
    const values = new Array(WINDOW).fill(0);

    function holds(c) {
      if (c.type === 'fixed') return values[c.i] === c.v;
      if (c.type === 'same') return values[c.i] === values[c.j];
      if (c.type === 'diff') return values[c.i] !== values[c.j];
      return values[c.j] === values[c.i] + c.by;
    }

    function assign(position) {
      if (position === WINDOW) return true;
      if (!used[position]) return assign(position + 1);
      for (let v = 0; v <= 9; v++) {
        values[position] = v;
        if (checks[position].every(holds) && assign(position + 1)) return true;
      }
      return false;
    }

    return assign(0);
  }

  // Cheap rejection of contradictions that backtracking would explore at length.
  function consistent(constraints) {
    const parent = [0, 1, 2, 3, 4, 5, 6, 7];
    const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    for (const c of constraints) {
      if (c.type === 'same') parent[find(c.i)] = find(c.j);
    }
    const value = new Map();
    for (const c of constraints) {
      if (c.type === 'diff' && find(c.i) === find(c.j)) return false;
      if (c.type === 'step' && find(c.i) === find(c.j)) return false;
      if (c.type === 'fixed') {
        const group = find(c.i);
        if (value.has(group) && value.get(group) !== c.v) return false;
        value.set(group, c.v);
      }
    }
    return true;
  }

  function satisfiableTogether(items) {
    const options = items.map(placements);

    function choose(index, constraints) {
      if (index === options.length) return solvable(constraints);
      return options[index].some((placement) => {
        const merged = constraints.concat(placement);
        return consistent(merged) && choose(index + 1, merged);
      });
    }

    return choose(0, []);
  }

  function isCompatible(a, b) {
    return satisfiableTogether([a, b]);
  }

  function structuralItems(p) {
    const items = [];
    if (p.identical) items.push({ kind: 'identical', n: p.identical });
    if (p.template) items.push({ kind: 'template', t: p.template });
    if (p.straight) items.push({ kind: 'straight' });
    if (p.palindrome) items.push({ kind: 'palindrome' });
    if (p.substring) items.push({ kind: 'substring', s: p.substring });
    return items;
  }

  function isSatisfiable(preferences) {
    const items = structuralItems(preferences);
    return items.length === 0 || satisfiableTogether(items);
  }

  function findConflicts(preferences, excluded) {
    const items = structuralItems(preferences);
    const conflicts = [];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        if (!isCompatible(items[i], items[j])) conflicts.push({ a: items[i], b: items[j] });
      }
    }
    items
      .filter((item) => item.kind === 'substring')
      .forEach((item) => {
        excluded
          .filter((digit) => item.s.includes(digit))
          .forEach((digit) => conflicts.push({ a: item, b: { kind: 'excluded', digit } }));
      });
    return conflicts;
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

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

  function isDigitList(list) {
    return (
      Array.isArray(list) &&
      list.every(isDigit) &&
      list.every((digit, i) => i === 0 || list[i - 1] < digit)
    );
  }

  function isValidRecord(data) {
    if (!data || data.v !== 1) return false;
    const p = data.preferences;
    if (!p || typeof p !== 'object') return false;
    return (
      typeof data.region === 'string' &&
      /^\d{0,2}$/.test(data.region) &&
      isDigitList(p.digits) &&
      ['singleRepeat', 'straight', 'palindrome'].every((key) => typeof p[key] === 'boolean') &&
      [null, 3, 4, 5].includes(p.identical) &&
      (p.template === null || (typeof p.template === 'string' && /^[A-Z]{4,8}$/.test(p.template))) &&
      typeof p.substring === 'string' &&
      /^\d{0,8}$/.test(p.substring) &&
      isDigitList(data.excluded) &&
      !p.digits.some((digit) => data.excluded.includes(digit)) &&
      typeof data.cardHead === 'boolean' &&
      (data.sort5 === 'best' || data.sort5 === 'group')
    );
  }

  // No migration: anything unreadable or invalid is treated as a first visit.
  function deserialize(text) {
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (_err) {
      return createDefaultState();
    }
    if (!isValidRecord(data)) return createDefaultState();

    const preferences = emptyPreferences();
    Object.keys(preferences).forEach((key) => {
      preferences[key] = data.preferences[key];
    });
    const state = {
      region: data.region,
      preferences,
      excluded: data.excluded,
      cardHead: data.cardHead,
      sort5: data.sort5,
    };
    return state.cardHead && state.region.length === 2 ? applyCardHead(state) : state;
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
