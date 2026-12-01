(function () {
  'use strict';

  const Rules = window.BocCardRules;
  const Preferences = window.BocPreferences;
  const Scoring = window.BocScoring;
  const Ranking = window.BocRanking;
  const Scheduler = window.BocScheduler;
  const Generator = window.BocGenerator;
  if (!Rules || !Preferences || !Scoring || !Ranking || !Scheduler || !Generator) {
    throw new Error('A required script failed to load.');
  }
  const STORAGE_KEY = 'boc2233.state';
  const LONG_PRESS_MS = 500;
  const LONG_PRESS_SLOP = 10;
  const COMMIT_DELAY_MS = 1000;

  const els = {
    tabAdvisor: document.getElementById('tabAdvisor'),
    tabGenerator: document.getElementById('tabGenerator'),
    advisorSection: document.getElementById('advisorSection'),
    generatorSection: document.getElementById('generatorSection'),
    advisorResultsView: document.getElementById('advisorResultsView'),
    generatorResultsView: document.getElementById('generatorResultsView'),

    previewRegion: document.getElementById('previewRegion'),
    previewAssigned: document.getElementById('previewAssigned'),
    previewTail: document.getElementById('previewTail'),
    previewTailHead: document.getElementById('previewTailHead'),
    previewTailEnd: document.getElementById('previewTailEnd'),
    legendAssigned: document.getElementById('legendAssigned'),
    legendTail: document.getElementById('legendTail'),

    // Advisor controls
    presetButtons: document.querySelectorAll('.preset-chip'),
    advisorRegionInput: document.getElementById('advisorRegionInput'),
    advisorRegionPreset: document.getElementById('advisorRegionPreset'),
    digitButtons: document.querySelectorAll('#digitPicker .digit-btn'),
    cardHeadBtn: document.getElementById('cardHeadBtn'),
    clearDigitsBtn: document.getElementById('clearDigitsBtn'),
    patSingleRepeat: document.getElementById('patSingleRepeat'),
    patIdentical: document.getElementById('patIdentical'),
    patIdenticalLen: document.getElementById('patIdenticalLen'),
    patTemplate: document.getElementById('patTemplate'),
    patTemplateType: document.getElementById('patTemplateType'),
    patTemplateCustom: document.getElementById('patTemplateCustom'),
    patTemplateInput: document.getElementById('patTemplateInput'),
    patTemplateHint: document.getElementById('patTemplateHint'),
    patSequential: document.getElementById('patSequential'),
    patPalindrome: document.getElementById('patPalindrome'),
    patSubstring: document.getElementById('patSubstring'),
    patSubstringInput: document.getElementById('patSubstringInput'),

    // Advisor results
    advisorSubtitle: document.getElementById('advisorSubtitle'),
    subTabTail6: document.getElementById('subTabTail6'),
    subTabTail5: document.getElementById('subTabTail5'),
    advisorStrategyTip: document.getElementById('advisorStrategyTip'),
    advisorFeedback: document.getElementById('advisorFeedback'),
    advisorProvisional: document.getElementById('advisorProvisional'),
    advisorProgressText: document.getElementById('advisorProgressText'),
    advisorUpdateBtn: document.getElementById('advisorUpdateBtn'),
    advisorList: document.getElementById('advisorList'),
    sort5Toggle: document.getElementById('sort5Toggle'),
    sortButtons: document.querySelectorAll('#sort5Toggle .sort-btn'),
    advisorBanner: document.getElementById('advisorBanner'),
    advisorMore: document.getElementById('advisorMore'),
    advisorLimitSelect: document.getElementById('advisorLimitSelect'),
    advisorLoadMoreBtn: document.getElementById('advisorLoadMoreBtn'),
    advisorEmptyState: document.getElementById('advisorEmptyState'),
    advisorEmptyText: document.querySelector('#advisorEmptyState p'),
    generatorOnly: document.querySelectorAll('.generator-only'),

    // Generator controls & results
    regionInput: document.getElementById('regionInput'),
    regionPreset: document.getElementById('regionPreset'),
    tailInput: document.getElementById('tailInput'),
    clearTailBtn: document.getElementById('clearTailBtn'),
    inputTailStatus: document.getElementById('inputTailStatus'),
    exampleButtons: document.querySelectorAll('.quick-examples .chip-btn'),

    ruleSequentialSelect: document.getElementById('ruleSequentialSelect'),
    showOnlyCompliant: document.getElementById('showOnlyCompliant'),
    hideExcluded: document.getElementById('hideExcluded'),
    excludeInput: document.getElementById('excludeInput'),
    excludeAddBtn: document.getElementById('excludeAddBtn'),
    excludeTags: document.getElementById('excludeTags'),
    prefSummary: document.getElementById('prefSummary'),
    clearPrefsBtn: document.getElementById('clearPrefsBtn'),
    thMatch: document.getElementById('thMatch'),

    resultsSubtitle: document.getElementById('resultsSubtitle'),
    statEnumerated: document.getElementById('statEnumerated'),
    statLuhn: document.getElementById('statLuhn'),
    statCompliant: document.getElementById('statCompliant'),
    statFiltered: document.getElementById('statFiltered'),
    resultsFeedback: document.getElementById('resultsFeedback'),
    resultsTableWrap: document.getElementById('resultsTableWrap'),
    resultsTbody: document.getElementById('resultsTbody'),
    emptyState: document.getElementById('emptyState'),
    emptyStateText: document.querySelector('#emptyState p'),
    copyCompliantBtn: document.getElementById('copyCompliantBtn'),
    exportCsvBtn: document.getElementById('exportCsvBtn'),
  };

  const EMPTY_TEXT = '暂无符合当前条件的卡号结果。';
  const HIDDEN_BY_RULES_TEXT =
    '当前尾号触发中行规则，所有号码已隐藏。取消勾选「仅显示完全合规的卡号」查看明细。';
  const HIDDEN_BY_EXCLUDED_TEXT =
    '剩余号码含排除数字，已隐藏。取消勾选「隐藏含排除数字号码」查看。';
  // Preference edits made on the generator page; the table follows after a pause.
  const GENERATOR_EDITS = ['clearPreferences', 'addExcluded', 'removeExcluded'];

  let activeTab = 'advisor';
  let activeSubTab = 'tail6';
  let state = loadState();
  let advisorView = null;
  let advisorNotice = null; // why nothing is being computed
  let runInput = null; // copy of the input behind the current advisor results
  let runSatisfiable = true;
  let renderedList = null; // what the advisor list currently shows
  let lastGeneration = null; // what the generator table currently shows
  let shownTail = ''; // the tail the generator page is showing
  let generatorTimer = null;
  const toastTimers = new Map();

  function detectTailMode(tailValue) {
    const clean = Rules.sanitizeDigits(tailValue).replace(/\*/g, '?');
    if (clean.length === 5) return 'tail5_last';
    if (clean.length === 6) return 'tail6';
    return null;
  }

  function getRuleOptions() {
    const seqVal = Number(els.ruleSequentialSelect.value);
    return {
      forbidSequential: seqVal > 0,
      minSequentialRun: seqVal > 0 ? seqVal : 4,
    };
  }

  function loadState() {
    let text = null;
    try {
      text = window.localStorage.getItem(STORAGE_KEY);
    } catch (_err) {
      // Storage unavailable: keep state in memory only.
    }
    return Preferences.deserialize(text);
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, Preferences.serialize(state));
    } catch (_err) {
      // Storage unavailable: keep state in memory only.
    }
  }

  function initRegionPresets() {
    [els.advisorRegionPreset, els.regionPreset].forEach((selectEl) => {
      Rules.REGION_PRESETS.forEach((item) => {
        const opt = document.createElement('option');
        opt.value = item.code;
        opt.textContent = item.label;
        selectEl.appendChild(opt);
      });
    });
  }

  // The only way state changes.
  function dispatch(action) {
    const identicalBefore = state.preferences.identical;
    state = Preferences.reduce(state, action);
    saveState();
    // A 5-in-a-row target only exists for 5-digit tails; switch once when chosen.
    if (state.preferences.identical === 5 && identicalBefore !== 5) setSubTab('tail5');
    renderControls();
    if (activeTab === 'advisor') refreshAdvisor();
    else if (GENERATOR_EDITS.includes(action.type)) scheduleGeneratorRender();
    else renderGeneratorTab();
  }

  function showToast(message, target = 'auto') {
    const el =
      target === 'advisor' || (target === 'auto' && activeTab === 'advisor')
        ? els.advisorFeedback
        : els.resultsFeedback;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimers.get(el));
    toastTimers.set(
      el,
      setTimeout(() => {
        el.hidden = true;
      }, 2600)
    );
  }

  function copyText(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(`已复制${label}`),
        () => fallbackCopy(text, label)
      );
    } else {
      fallbackCopy(text, label);
    }
  }

  function fallbackCopy(text, label) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch (_err) {
      // Reported below.
    }
    document.body.removeChild(ta);
    showToast(copied ? `已复制${label}` : '复制失败，请手动复制');
  }

  // Digits 9-16 split by tail length, keeping the real 4-4-4-4 grouping.
  function paintPreview(tailLength, assigned, tail) {
    const assignedRange = tailLength === 5 ? '9–11' : '9–10';
    const tailRange = tailLength === 5 ? '12–16' : '11–16';
    els.previewAssigned.textContent = assigned;
    els.previewTailHead.textContent = tail.slice(0, -4);
    els.previewTailEnd.textContent = tail.slice(-4);
    els.legendAssigned.textContent = `${assignedRange} 系统派发`;
    els.legendTail.textContent = `${tailRange} 自选（末位校验）`;
    els.previewAssigned.title = `第${assignedRange.replace('–', '-')}位：系统派发位`;
    els.previewTail.title = `第${tailRange.replace('–', '-')}位：自选尾号（第16位为校验位）`;
  }

  function updateCardPreview() {
    els.previewRegion.textContent = (state.region + '__').slice(0, 2);

    if (activeTab === 'advisor') {
      const length = activeSubTab === 'tail5' ? 5 : 6;
      const first = advisorItems()[0];
      if (first) {
        paintPreview(length, first.bestCard.slice(8, 16 - length), first.tail);
      } else {
        paintPreview(length, '?'.repeat(8 - length), '_'.repeat(length));
      }
      return;
    }

    const typed = Rules.sanitizeDigits(els.tailInput.value).replace(/\*/g, '?');
    if (typed.length === 5) paintPreview(5, '???', typed);
    else paintPreview(6, '??', (typed + '______').slice(0, 6));
  }

  function createSegmentNode(text, className) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  }

  function buildSegmentedCardCell(cardNumber, assignedLength) {
    const wrapper = document.createElement('div');
    wrapper.className = 'card-mono';
    const assignedEnd = 8 + assignedLength;

    const getDigitClass = (idx) => {
      if (idx < 6) return 'c-bin';
      if (idx < 8) return 'c-region';
      if (idx < assignedEnd) return 'c-assigned';
      return 'c-tail';
    };

    for (let group = 0; group < 4; group++) {
      if (group > 0) {
        wrapper.appendChild(document.createTextNode(' '));
      }
      const start = group * 4;
      const end = start + 4;
      let runStart = start;
      let runClass = getDigitClass(start);

      for (let i = start + 1; i <= end; i++) {
        const nextClass = i < end ? getDigitClass(i) : null;
        if (nextClass !== runClass) {
          wrapper.appendChild(createSegmentNode(cardNumber.slice(runStart, i), runClass));
          runStart = i;
          runClass = nextClass;
        }
      }
    }

    return wrapper;
  }

  // ========================
  // Preference controls
  // ========================

  // Commits a text field after a pause or on blur, and only if the user edited it.
  function delayedCommit(input, commit) {
    let timer = null;
    let pending = false;
    const cancel = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = false;
    };
    const flush = () => {
      if (!pending) return;
      cancel();
      commit();
    };
    input.addEventListener('blur', flush);
    return {
      cancel,
      isPending: () => pending,
      schedule() {
        cancel();
        pending = true;
        timer = setTimeout(flush, COMMIT_DELAY_MS);
      },
    };
  }

  let templateTouched = false; // show the length hint only after an invalid commit

  function commitTemplate() {
    const text = els.patTemplateInput.value;
    templateTouched = true;
    dispatch({ type: 'setTemplate', value: text });
  }

  function commitSubstring() {
    dispatch({ type: 'setSubstring', value: els.patSubstringInput.value });
  }

  const templateCommit = delayedCommit(els.patTemplateInput, commitTemplate);
  const substringCommit = delayedCommit(els.patSubstringInput, commitSubstring);

  // Makes the text fields mirror state after a preset or a clear.
  function syncTextControls() {
    templateCommit.cancel();
    substringCommit.cancel();
    templateTouched = false;
    const { template, substring } = state.preferences;
    els.patSubstringInput.value = substring;
    els.patTemplateInput.value = '';
    if (template) els.patTemplateType.value = template;
    else if (els.patTemplateType.value === 'custom') els.patTemplateType.selectedIndex = 0;
  }

  function renderControls() {
    const p = state.preferences;

    [els.advisorRegionInput, els.regionInput].forEach((input) => {
      if (input.value !== state.region) input.value = state.region;
    });
    const known = Rules.REGION_PRESETS.some((item) => item.code === state.region);
    els.advisorRegionPreset.value = known ? state.region : '';
    els.regionPreset.value = known ? state.region : '';

    const activeKey = Preferences.activePreset(state);
    els.presetButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === activeKey);
    });

    els.digitButtons.forEach((btn) => {
      const digit = btn.dataset.digit;
      const preferred = p.digits.includes(digit);
      const excluded = state.excluded.includes(digit);
      btn.classList.toggle('active', preferred);
      btn.classList.toggle('excluded', excluded);
      const label = preferred ? '偏好' : excluded ? '已排除' : '未选';
      btn.setAttribute('aria-label', `数字 ${digit}，${label}`);
    });

    els.excludeTags.textContent = '';
    state.excluded.forEach((digit) => {
      const tag = document.createElement('button');
      tag.type = 'button';
      tag.className = 'exclude-tag';
      tag.textContent = `${digit}×`;
      tag.setAttribute('aria-label', `取消排除数字 ${digit}`);
      tag.addEventListener('click', () => dispatch({ type: 'removeExcluded', digit }));
      els.excludeTags.appendChild(tag);
    });
    const summary = Generator.summarizePreferences(p);
    els.prefSummary.textContent = summary || '当前没有偏好';
    els.clearPrefsBtn.disabled = !Preferences.hasPreferences(p);

    els.cardHeadBtn.classList.toggle('active', state.cardHead);
    els.cardHeadBtn.setAttribute('aria-pressed', String(state.cardHead));

    els.patSingleRepeat.checked = p.singleRepeat;
    els.patSequential.checked = p.straight;
    els.patPalindrome.checked = p.palindrome;
    els.patIdentical.checked = p.identical !== null;
    if (p.identical !== null) els.patIdenticalLen.value = String(p.identical);

    els.patTemplate.checked = p.template !== null;
    if (p.template !== null && els.patTemplateType.value !== 'custom') {
      if (Preferences.TEMPLATES.includes(p.template)) {
        els.patTemplateType.value = p.template;
      } else {
        els.patTemplateType.value = 'custom';
      }
    }
    const custom = els.patTemplateType.value === 'custom';
    els.patTemplateCustom.hidden = !custom;
    // A saved custom template (not one of the common ones) fills the text field.
    const isCustomTemplate = p.template !== null && !Preferences.TEMPLATES.includes(p.template);
    if (custom && !templateCommit.isPending() && isCustomTemplate) {
      els.patTemplateInput.value = p.template;
    }
    const invalid =
      custom &&
      templateTouched &&
      !templateCommit.isPending() &&
      Preferences.normalizeTemplate(els.patTemplateInput.value) === null;
    els.patTemplateHint.textContent = invalid
      ? '需 4–8 个字母'
      : '4–8 个字母，相同字母代表相同数字，不同字母代表不同数字。';
    els.patTemplateHint.classList.toggle('is-error', invalid);

    els.patSubstring.checked = p.substring !== '';
    if (p.substring !== '' && !substringCommit.isPending()) {
      els.patSubstringInput.value = p.substring;
    }
  }

  // Left click toggles "preferred"; right click or a 500 ms touch press toggles "excluded".
  function bindDigitButton(btn) {
    const digit = btn.dataset.digit;
    let pointerType = null;
    let timer = null;
    let origin = null;
    let swallowClick = false;
    const isTouch = () => pointerType === 'touch' || pointerType === 'pen';
    const stopTimer = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };

    btn.addEventListener('pointerdown', (event) => {
      pointerType = event.pointerType;
      swallowClick = false;
      stopTimer();
      if (!isTouch()) return;
      origin = { x: event.clientX, y: event.clientY };
      timer = setTimeout(() => {
        timer = null;
        swallowClick = true;
        dispatch({ type: 'toggleExcluded', digit });
      }, LONG_PRESS_MS);
    });
    btn.addEventListener('pointermove', (event) => {
      if (timer === null) return;
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > LONG_PRESS_SLOP) {
        stopTimer();
      }
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => {
      btn.addEventListener(type, stopTimer);
    });
    btn.addEventListener('keydown', () => {
      pointerType = null;
      swallowClick = false;
    });
    btn.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (!isTouch()) dispatch({ type: 'toggleExcluded', digit });
    });
    btn.addEventListener('click', () => {
      if (swallowClick) {
        swallowClick = false;
        return;
      }
      dispatch({ type: 'toggleDigit', digit });
    });
  }

  // Filters a text field while typing, leaving input method composition alone.
  function bindFilteredInput(input, filter, onEdit) {
    const apply = () => {
      const next = filter(input.value);
      if (next !== input.value) input.value = next;
      onEdit();
    };
    input.addEventListener('input', (event) => {
      if (!event.isComposing) apply();
    });
    input.addEventListener('compositionend', apply);
  }

  function bindPreferenceControls() {
    els.presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        templateCommit.cancel();
        substringCommit.cancel();
        dispatch({ type: 'applyPreset', preset: btn.dataset.preset });
        syncTextControls();
        renderControls();
      });
    });
    els.digitButtons.forEach(bindDigitButton);
    els.cardHeadBtn.addEventListener('click', () => dispatch({ type: 'toggleCardHead' }));
    els.clearDigitsBtn.addEventListener('click', () => dispatch({ type: 'clearDigits' }));

    [
      [els.patSingleRepeat, 'singleRepeat'],
      [els.patSequential, 'straight'],
      [els.patPalindrome, 'palindrome'],
    ].forEach(([box, key]) => {
      box.addEventListener('change', () => dispatch({ type: 'setFlag', key, value: box.checked }));
    });

    const identicalValue = () => Number(els.patIdenticalLen.value);
    els.patIdentical.addEventListener('change', () => {
      dispatch({ type: 'setIdentical', value: els.patIdentical.checked ? identicalValue() : null });
    });
    els.patIdenticalLen.addEventListener('change', () => {
      dispatch({ type: 'setIdentical', value: identicalValue() });
    });

    // Keep the text field focused while its checkbox is clicked, so blur does not
    // commit just before the checkbox toggles the same value back.
    [els.patTemplate, els.patSubstring].forEach((box) => {
      box.parentElement.addEventListener('mousedown', (event) => event.preventDefault());
    });

    els.patTemplate.addEventListener('change', () => {
      const wanted = els.patTemplate.checked;
      templateCommit.cancel();
      if (!wanted) {
        dispatch({ type: 'setTemplate', value: null });
      } else if (els.patTemplateType.value === 'custom') {
        commitTemplate();
        if (state.preferences.template === null) els.patTemplateInput.focus();
      } else {
        dispatch({ type: 'setTemplate', value: els.patTemplateType.value });
      }
    });
    els.patTemplateType.addEventListener('change', () => {
      templateCommit.cancel();
      templateTouched = false;
      const value = els.patTemplateType.value;
      if (value !== 'custom') {
        dispatch({ type: 'setTemplate', value });
      } else if (Preferences.normalizeTemplate(els.patTemplateInput.value) !== null) {
        commitTemplate();
      } else {
        renderControls();
        els.patTemplateInput.focus();
      }
    });
    // Leaving the field applies it even if nothing was typed (SPEC 4.6). Runs after
    // delayedCommit's own blur handler, which marks the field as already committed.
    els.patTemplateInput.addEventListener('blur', () => {
      const invalid = Preferences.normalizeTemplate(els.patTemplateInput.value) === null;
      if (els.patTemplateType.value === 'custom' && !templateTouched && invalid) commitTemplate();
    });
    bindFilteredInput(
      els.patTemplateInput,
      (value) => value.replace(/[^A-Za-z]/g, '').toUpperCase(),
      () => {
        templateTouched = false;
        templateCommit.schedule();
        renderControls();
      }
    );

    els.patSubstring.addEventListener('change', () => {
      substringCommit.cancel();
      if (els.patSubstring.checked) {
        commitSubstring();
        if (state.preferences.substring === '') els.patSubstringInput.focus();
      } else {
        dispatch({ type: 'setSubstring', value: '' });
      }
    });
    bindFilteredInput(
      els.patSubstringInput,
      (value) => value.replace(/\D/g, '').slice(0, 8),
      () => substringCommit.schedule()
    );

    [
      [els.advisorRegionInput, 'input'],
      [els.regionInput, 'input'],
      [els.advisorRegionPreset, 'change'],
      [els.regionPreset, 'change'],
    ].forEach(([control, type]) => {
      control.addEventListener(type, () => {
        if (type === 'change' && !control.value) return;
        dispatch({ type: 'setRegion', region: control.value });
      });
    });
  }

  // ========================
  // Strategy Advisor
  // ========================

  function createScheduler() {
    const timers = {
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id),
    };
    const createLocalRunner = () =>
      Scheduler.createLocalRunner(Object.assign({ Ranking, now: () => Date.now() }, timers));
    let source = null;
    const createWorkerRunner = () => {
      source = source || Scheduler.buildWorkerSource(Scoring.factory, Ranking.factory);
      return Scheduler.createWorkerRunner({
        source,
        WorkerCtor: window.Worker,
        BlobCtor: window.Blob,
        URLApi: window.URL,
      });
    };
    return Scheduler.createScheduler(
      Object.assign(
        {
          createRunner: typeof window.Worker === 'function' ? createWorkerRunner : createLocalRunner,
          createFallbackRunner: createLocalRunner,
          onChange(view) {
            advisorView = view;
            renderAdvisor();
          },
        },
        timers
      )
    );
  }

  const scheduler = createScheduler();

  function refreshAdvisor() {
    if (activeTab !== 'advisor') return;
    const { region, preferences, excluded } = state;
    const { forbidSequential, minSequentialRun } = getRuleOptions();

    if (region.length < 2) {
      advisorNotice = '请输入 2 位地区位';
    } else if (!Preferences.hasPreferences(preferences)) {
      advisorNotice = '请先选择偏好（偏好数字、排列模式或必含子串）';
    } else if (Preferences.findConflicts(preferences, excluded).length > 0) {
      advisorNotice = '无可用组合，请更改偏好';
    } else {
      advisorNotice = null;
    }

    if (advisorNotice) {
      runInput = null;
      scheduler.request(null);
    } else {
      // Set before requesting: the scheduler renders synchronously.
      runInput = JSON.parse(
        JSON.stringify({
          region,
          preferences,
          excluded,
          rules: { forbidSequential, minSequentialRun },
        })
      );
      runSatisfiable = Preferences.isSatisfiable(runInput.preferences);
      scheduler.request(runInput);
    }
    renderAdvisor();
  }

  function currentListKey() {
    if (activeSubTab === 'tail6') return 'tail6';
    return state.sort5 === 'group' ? 'tail5group' : 'tail5best';
  }

  function advisorItems() {
    const shown = renderedList && renderedList.results;
    return shown ? shown[renderedList.key].items : [];
  }

  function percentDone() {
    const progress = advisorView && advisorView.progress;
    return progress ? Math.floor((progress.done * 100) / progress.total) : 0;
  }

  function buildStrategyTip() {
    if (activeSubTab === 'tail6') {
      els.advisorStrategyTip.className = 'strategy-tip tip-sniper';
      els.advisorStrategyTip.innerHTML =
        '<strong>🎯 6位精准狙击实战提示：</strong>每个 6 位尾号全部合法组合只有 <strong>10 个</strong>，App 第一屏即展示全空间。<strong>请勿对同一个 6 位尾号反复点「换一组」</strong>，建议把每日 5 次机会分配给下方 Top 5 个不同尾号。';
    } else {
      els.advisorStrategyTip.className = 'strategy-tip tip-wide';
      els.advisorStrategyTip.innerHTML =
        '<strong>🌐 5位广域抗占用实战提示：</strong>每个 5 位尾号对应 <strong>100 个</strong>合法卡号，热门地区极品被抢时可用作兜底。可在同一尾号下连续点击「换一组」做不重复抽样（每日 5 次最多看 50 个）。';
    }
  }

  // Everything on a card comes from the input that started its computation.
  function buildResultCard(item, index, key, degreeCount) {
    const { preferences, excluded, region } = runInput;
    const card = document.createElement('article');
    card.className = 'strategy-card' + (index === 0 ? ' is-top' : '');

    const head = document.createElement('div');
    head.className = 'strategy-card-head';
    const title = document.createElement('div');
    title.className = 'strategy-rank-tail';
    title.append(
      createSegmentNode(`#${item.rank}`, 'rank-badge'),
      createSegmentNode(item.tail, 'strategy-tail-code')
    );
    head.appendChild(title);
    if (item.tied > 1) head.appendChild(createSegmentNode(`同分 ${item.tied} 个`, 'tie-badge'));

    const showcase = document.createElement('div');
    showcase.className = 'strategy-showcase';
    showcase.append(
      createSegmentNode('★ 本组最佳 →', 'showcase-label'),
      buildSegmentedCardCell(item.bestCard, 8 - item.tail.length)
    );
    card.append(head, showcase);

    const tags = Scoring.scoreCard(item.bestCard, preferences, excluded).tags;
    if (tags.length > 0) {
      const row = document.createElement('div');
      row.className = 'highlight-tags';
      tags.forEach((tag, i) => {
        if (i > 0) row.appendChild(document.createTextNode(' '));
        row.appendChild(createSegmentNode(tag, 'highlight-tag'));
      });
      card.appendChild(row);
    }

    const compact = (score) => Scoring.formatScore(score, degreeCount, { compact: true });
    let parts;
    if (key === 'tail6') {
      parts = item.distribution.map((entry) => `${compact(entry)} ×${entry.count}`);
    } else {
      const best = `最佳 ${compact(item.best)} ×${item.bestCount}`;
      let mean = `整组均值 ${(item.sumHits / item.cardCount).toFixed(2)}项`;
      const percent = Scoring.formatPercent(item.sumDegree, degreeCount * item.cardCount);
      if (percent !== null) mean += ` · ${percent}%`;
      parts = key === 'tail5group' ? [mean, best] : [best, mean];
    }
    const summary = document.createElement('div');
    summary.className = 'strategy-summary';
    parts.forEach((part, i) => {
      if (i > 0) summary.appendChild(document.createTextNode(' ｜ '));
      summary.appendChild(createSegmentNode(part, 'summary-part'));
    });

    const actions = document.createElement('div');
    actions.className = 'strategy-actions';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn-secondary btn-copy-tail';
    copy.textContent = '复制号码';
    copy.addEventListener('click', () => copyText(item.tail, `尾号 ${item.tail}`));
    const view = document.createElement('button');
    view.type = 'button';
    view.className = 'btn-primary-soft btn-view-all';
    view.textContent = `查看全部 ${item.cardCount} 个 →`;
    view.addEventListener('click', () => {
      els.tailInput.value = item.tail;
      dispatch({ type: 'setRegion', region });
      switchTab('generator');
      tailController.set(item.tail);
    });
    actions.append(copy, view);

    card.append(summary, actions);
    return card;
  }

  // What the result area should say for the current view, first matching rule first.
  function describeAdvisor() {
    const view = advisorView;
    const out = { empty: advisorNotice, banner: null, results: null };
    if (advisorNotice || !view || !runInput) return out;
    if (view.error) {
      out.banner = `计算失败：${view.error}`;
      return out;
    }
    if (activeSubTab === 'tail6' && runInput.preferences.identical === 5) {
      out.empty = '五连需使用 5 位尾号';
      return out;
    }
    const computing = `计算中…（${percentDone()}%）`;
    const results = view.results;
    if (!results) {
      out.empty = computing;
      return out;
    }
    const list = results[currentListKey()];
    if (view.phase === 'final' && list.total === 0) {
      out.empty = '无可用组合，请更改偏好';
      return out;
    }
    out.results = results;
    if (list.items.length === 0) out.empty = computing;
    if (!runSatisfiable) {
      out.banner = '所选偏好两两不冲突，但无法同时满足，请更改偏好';
    } else if (view.phase === 'final' && results.templateMatched === false) {
      out.banner =
        runInput.excluded.length > 0 ? '无可用组合，请更改偏好' : '当前地区位无可用组合';
    }
    return out;
  }

  // "Load more" produces counts outside 20 / 50 / 100. Show them as a temporary,
  // unselectable option so that every listed choice can still be picked.
  function showLimit(limit) {
    const select = els.advisorLimitSelect;
    const value = String(limit);
    let extra = select.querySelector('option[data-current]');
    if (extra && extra.value !== value) {
      extra.remove();
      extra = null;
    }
    if (!extra && !Array.from(select.options).some((o) => o.value === value)) {
      extra = new Option(value, value);
      extra.dataset.current = '';
      extra.disabled = true;
      extra.hidden = true;
      select.add(extra);
    }
    select.value = value;
  }

  function renderAdvisor() {
    buildStrategyTip();
    const view = advisorView;
    const key = currentListKey();
    const { empty, banner, results } = describeAdvisor();

    els.sort5Toggle.hidden = activeSubTab !== 'tail5';
    els.sortButtons.forEach((btn) => {
      const active = btn.dataset.sort === state.sort5;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    els.advisorBanner.hidden = !banner;
    if (els.advisorBanner.textContent !== (banner || '')) {
      els.advisorBanner.textContent = banner || '';
    }
    els.advisorEmptyState.hidden = !empty;
    els.advisorEmptyText.textContent = empty || '';

    const provisional = Boolean(results) && view.phase === 'provisional';
    els.advisorProvisional.hidden = !provisional;
    if (provisional) {
      els.advisorProgressText.textContent = `临时排名 · 已完成 ${percentDone()}%`;
      els.advisorUpdateBtn.hidden = !(view.finalReady || view.updateAvailable[key]);
      els.advisorUpdateBtn.textContent = view.finalReady
        ? '最终排名已就绪，点击更新'
        : '有更高排名结果，点击更新';
    }

    const list = results && results[key];
    const poolLabel = activeSubTab === 'tail6' ? '6位精准（10个/组）' : '5位广域（100个/组）';
    els.advisorSubtitle.textContent = list
      ? `地区位 ${runInput.region} · ${poolLabel} · 共 ${list.total} 个尾号参与排名`
      : '';

    els.advisorMore.hidden = !list || list.items.length === 0;
    if (list) {
      const ready = view.phase === 'final' && !view.pageBusy;
      els.advisorLimitSelect.disabled = !ready;
      els.advisorLoadMoreBtn.disabled = !ready;
      els.advisorLoadMoreBtn.hidden = list.items.length >= list.total;
      showLimit(view.limit);
    }

    // Redraw only when the shown data changes, never for progress updates.
    if (!renderedList || renderedList.results !== results || renderedList.key !== key) {
      // Paging keeps the scroll position; a different list starts at the top.
      const keepScroll = renderedList && renderedList.key === key && renderedList.results;
      const scrollTop = keepScroll ? els.advisorList.scrollTop : 0;
      renderedList = { results, key };
      els.advisorList.textContent = '';
      if (list) {
        els.advisorList.append(
          ...list.items.map((item, i) => buildResultCard(item, i, key, results.degreeCount))
        );
      }
      els.advisorList.scrollTop = scrollTop;
    }
    if (activeTab === 'advisor') updateCardPreview();
  }

  // ========================
  // Tail Generator
  // ========================

  function generate(tail, region, rules) {
    const mode = detectTailMode(tail);
    if (!mode) {
      return {
        ok: false,
        error: `请输入 5 位或 6 位自选尾号（当前 ${tail.length} 位）`,
        candidates: [],
      };
    }
    return Rules.generateCandidates({ mode, region, tail, rules });
  }

  const tailController = Generator.createTailController({
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id),
    validate: (tail) => generate(tail, '01').ok,
    onCommit(tail) {
      shownTail = tail;
      renderGeneratorTab();
    },
    onPending(tail, reason) {
      // While typing continues the previous results stay on screen.
      if (reason === 'waiting') return;
      shownTail = tail;
      renderGeneratorTab();
    },
  });

  function renderInputTailAlert(res) {
    const el = els.inputTailStatus;
    el.hidden = false;
    if (!res.ok) {
      el.className = 'inline-alert is-error';
      el.textContent = res.error;
      return;
    }

    if (res.wildcardCount > 0) {
      el.className = 'inline-alert is-ok';
      el.textContent = `已展开 ${res.wildcardCount} 个通配符，共推算 ${res.luhnMatchCount} 个通过 Luhn 校验的候选卡号（其中 ${res.compliantCount} 个符合当前规则）。`;
      return;
    }

    if (res.inputTailCheck && !res.inputTailCheck.passed) {
      el.className = 'inline-alert is-warn';
      const reasons = res.inputTailCheck.violations.map((v) => v.message).join('；');
      const advice = els.showOnlyCompliant.checked
        ? '取消勾选「仅显示完全合规的卡号」可查看明细。'
        : '';
      el.textContent = `自选尾号本身触发规则拦截：${reasons}。${advice}`;
      return;
    }

    el.className = 'inline-alert is-ok';
    el.textContent = `自选尾号合规，以下 ${res.compliantCount} 个完整卡号均通过 Luhn 校验与中行规则。`;
  }

  function createCell(...children) {
    const td = document.createElement('td');
    td.append(...children);
    return td;
  }

  function createBlock(text, className) {
    const div = document.createElement('div');
    div.className = className;
    div.textContent = text;
    return div;
  }

  function buildResultTableRow({ candidate, excludedFound, score }, index, prepared) {
    const tr = document.createElement('tr');
    tr.classList.toggle('row-filtered', !candidate.passedRules);
    tr.classList.toggle('row-excluded', excludedFound.length > 0);

    tr.append(
      createCell(String(index + 1)),
      createCell(buildSegmentedCardCell(candidate.cardNumber, candidate.segments.assigned.length))
    );

    if (prepared.scored) {
      const cell = createCell();
      if (score.tags.length > 0) cell.appendChild(createBlock(score.tags.join(' · '), 'match-tags'));
      cell.appendChild(
        createBlock(Scoring.formatScore(score, prepared.degreeCount), 'match-score')
      );
      tr.appendChild(cell);
    }

    const status = createBlock('', 'rule-status');
    if (!candidate.passedRules) {
      status.append(
        createSegmentNode('规则拦截', 'pill pill-fail'),
        createBlock(candidate.violations.map((v) => v.message).join('；'), 'violation-note')
      );
    }
    if (excludedFound.length > 0) {
      status.appendChild(
        createSegmentNode(`含排除数字 ${excludedFound.join('、')}`, 'pill pill-excluded')
      );
    }
    if (!status.firstChild) status.appendChild(createSegmentNode('合规推荐', 'pill pill-pass'));

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-mini-btn';
    copyBtn.textContent = '复制';
    copyBtn.addEventListener('click', () =>
      copyText(candidate.cardNumber, `卡号 ${candidate.cardNumber}`)
    );

    tr.append(createCell(status), createCell(copyBtn));
    return tr;
  }

  function cancelGeneratorRender() {
    if (generatorTimer !== null) window.clearTimeout(generatorTimer);
    generatorTimer = null;
  }

  function scheduleGeneratorRender() {
    cancelGeneratorRender();
    generatorTimer = window.setTimeout(renderGeneratorTab, Generator.DEBOUNCE_MS);
  }

  function renderGeneratorResults() {
    const res = generate(shownTail, state.region, getRuleOptions());
    renderInputTailAlert(res);
    els.resultsTbody.textContent = '';

    const stats = res.ok
      ? [res.totalEnumerated, res.luhnMatchCount, res.compliantCount, res.filteredOutCount]
      : [0, 0, 0, 0];
    [els.statEnumerated, els.statLuhn, els.statCompliant, els.statFiltered].forEach((el, i) => {
      el.textContent = String(stats[i]);
    });

    if (!res.ok) {
      lastGeneration = null;
      els.resultsSubtitle.textContent = res.error;
      els.resultsTableWrap.hidden = true;
      els.emptyStateText.textContent = EMPTY_TEXT;
      els.emptyState.hidden = false;
      return;
    }

    const prepared = Generator.prepareRows(res.candidates, {
      preferences: state.preferences,
      excluded: state.excluded,
      hideNonCompliant: els.showOnlyCompliant.checked,
      hideExcluded: els.hideExcluded.checked,
    });
    lastGeneration = { region: res.region, prepared };

    els.resultsSubtitle.textContent = `地区号 ${res.region} · 共 ${res.luhnMatchCount} 个 Luhn 成立卡号，当前显示 ${prepared.rows.length} 条`;
    els.thMatch.hidden = !prepared.scored;

    const isEmpty = prepared.rows.length === 0;
    els.resultsTableWrap.hidden = isEmpty;
    els.emptyState.hidden = !isEmpty;
    if (isEmpty) {
      let text = EMPTY_TEXT;
      if (res.candidates.length > 0 && prepared.hiddenByRules === res.candidates.length) {
        text = HIDDEN_BY_RULES_TEXT;
      } else if (prepared.hiddenByExcluded > 0) {
        text = HIDDEN_BY_EXCLUDED_TEXT;
      }
      els.emptyStateText.textContent = text;
      return;
    }

    els.resultsTbody.append(
      ...prepared.rows.map((row, i) => buildResultTableRow(row, i, prepared))
    );
  }

  function copyCompliant() {
    if (!lastGeneration) {
      showToast('请先输入有效的地区位与尾号', 'generator');
      return;
    }
    const list = lastGeneration.prepared.rows
      .filter((row) => row.candidate.passedRules)
      .map((row) => row.candidate.cardNumber);
    if (list.length === 0) {
      showToast('当前没有完全合规的卡号可复制', 'generator');
      return;
    }
    copyText(list.join('\n'), `全部 ${list.length} 个合规卡号`);
  }

  function exportCsv() {
    if (!lastGeneration || lastGeneration.prepared.rows.length === 0) {
      showToast('当前没有可导出的卡号结果', 'generator');
      return;
    }
    const { rows, degreeCount } = lastGeneration.prepared;
    const csv = Generator.buildCsv(rows, degreeCount);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `boc-2233-${lastGeneration.region}-${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`已导出 ${rows.length} 条记录到 CSV`, 'generator');
  }

  // ========================
  // Navigation & Events
  // ========================

  function switchTab(tab) {
    activeTab = tab;
    const isAdvisor = tab === 'advisor';
    els.tabAdvisor.classList.toggle('active', isAdvisor);
    els.tabGenerator.classList.toggle('active', !isAdvisor);
    els.tabAdvisor.setAttribute('aria-selected', String(isAdvisor));
    els.tabGenerator.setAttribute('aria-selected', String(!isAdvisor));

    els.advisorSection.hidden = !isAdvisor;
    els.generatorSection.hidden = isAdvisor;
    els.advisorResultsView.hidden = !isAdvisor;
    els.generatorResultsView.hidden = isAdvisor;

    els.generatorOnly.forEach((el) => {
      el.hidden = isAdvisor;
    });

    if (isAdvisor) refreshAdvisor();
    else renderGeneratorTab();
  }

  function setSubTab(subTab) {
    activeSubTab = subTab;
    const isTail6 = subTab === 'tail6';
    els.subTabTail6.classList.toggle('active', isTail6);
    els.subTabTail5.classList.toggle('active', !isTail6);
    els.subTabTail6.setAttribute('aria-selected', String(isTail6));
    els.subTabTail5.setAttribute('aria-selected', String(!isTail6));
  }

  function switchSubTab(subTab) {
    setSubTab(subTab);
    renderAdvisor();
  }

  function renderGeneratorTab() {
    cancelGeneratorRender();
    renderGeneratorResults();
    if (activeTab === 'generator') updateCardPreview();
  }

  // Rule controls changed.
  function updateAll() {
    if (activeTab === 'advisor') refreshAdvisor();
    else renderGeneratorTab();
  }

  function bindEvents() {
    els.tabAdvisor.addEventListener('click', () => switchTab('advisor'));
    els.tabGenerator.addEventListener('click', () => switchTab('generator'));
    els.subTabTail6.addEventListener('click', () => switchSubTab('tail6'));
    els.subTabTail5.addEventListener('click', () => switchSubTab('tail5'));

    bindPreferenceControls();
    els.advisorUpdateBtn.addEventListener('click', () => scheduler.applyLatest());
    els.advisorLoadMoreBtn.addEventListener('click', () => {
      scheduler.setLimit(advisorView.limit + 20);
    });
    els.advisorLimitSelect.addEventListener('change', () => {
      scheduler.setLimit(Number(els.advisorLimitSelect.value));
    });
    els.sortButtons.forEach((btn) => {
      btn.addEventListener('click', () => dispatch({ type: 'setSort5', value: btn.dataset.sort }));
    });

    els.exampleButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        els.tailInput.value = btn.dataset.example || '';
        updateCardPreview();
        tailController.set(els.tailInput.value);
      });
    });

    els.tailInput.addEventListener('input', () => {
      updateCardPreview();
      tailController.input(els.tailInput.value);
    });

    els.clearTailBtn.addEventListener('click', () => {
      els.tailInput.value = '';
      els.tailInput.focus();
      tailController.clear();
    });

    const addExcluded = () => {
      const digits = els.excludeInput.value;
      els.excludeInput.value = '';
      if (digits) dispatch({ type: 'addExcluded', digits });
    };
    bindFilteredInput(els.excludeInput, (value) => value.replace(/\D/g, ''), () => {});
    els.excludeAddBtn.addEventListener('click', addExcluded);
    els.excludeInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) addExcluded();
    });
    els.clearPrefsBtn.addEventListener('click', () => {
      templateCommit.cancel();
      substringCommit.cancel();
      dispatch({ type: 'clearPreferences' });
      syncTextControls();
      renderControls();
    });

    [els.ruleSequentialSelect, els.showOnlyCompliant, els.hideExcluded].forEach((control) => {
      control.addEventListener('change', updateAll);
    });

    els.copyCompliantBtn.addEventListener('click', copyCompliant);
    els.exportCsvBtn.addEventListener('click', exportCsv);
  }

  initRegionPresets();
  bindEvents();
  saveState();
  syncTextControls();
  renderControls();
  if (state.preferences.identical === 5) setSubTab('tail5');
  shownTail = Rules.sanitizeDigits(els.tailInput.value).replace(/\*/g, '?');
  switchTab('advisor');
})();
