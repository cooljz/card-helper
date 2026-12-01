(function () {
  'use strict';

  const Rules = window.BocCardRules;
  const Prefs = window.BocPreferences;
  const Scoring = window.BocScoring;
  const Ranking = window.BocRanking;
  const Scheduler = window.BocScheduler;
  const Generator = window.BocGenerator;

  if (!Rules || !Prefs || !Scoring || !Ranking || !Scheduler || !Generator) {
    throw new Error('Required application modules failed to load.');
  }

  const STORAGE_KEY = 'boc2233.state';

  const els = {
    tabAdvisor: document.getElementById('tabAdvisor'),
    tabGenerator: document.getElementById('tabGenerator'),
    advisorSection: document.getElementById('advisorSection'),
    generatorSection: document.getElementById('generatorSection'),
    advisorResultsView: document.getElementById('advisorResultsView'),
    generatorResultsView: document.getElementById('generatorResultsView'),

    previewRegion: document.getElementById('previewRegion'),
    previewAssigned: document.getElementById('previewAssigned'),
    previewTailHead: document.getElementById('previewTailHead'),
    previewTailRest: document.getElementById('previewTailRest'),
    legendAssigned: document.getElementById('legendAssigned'),
    legendTail: document.getElementById('legendTail'),

    // Advisor controls
    presetButtons: document.querySelectorAll('.preset-chip'),
    advisorRegionInput: document.getElementById('advisorRegionInput'),
    advisorRegionPreset: document.getElementById('advisorRegionPreset'),
    cardHeadBtn: document.getElementById('cardHeadBtn'),
    clearDigitsBtn: document.getElementById('clearDigitsBtn'),
    digitPicker: document.getElementById('digitPicker'),
    digitButtons: document.querySelectorAll('#digitPicker .digit-btn'),
    patSingleRepeat: document.getElementById('patSingleRepeat'),
    patIdentical: document.getElementById('patIdentical'),
    patIdenticalLen: document.getElementById('patIdenticalLen'),
    patTemplate: document.getElementById('patTemplate'),
    patTemplateType: document.getElementById('patTemplateType'),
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
    sort5Toggle: document.getElementById('sort5Toggle'),
    sort5Buttons: document.querySelectorAll('#sort5Toggle .sort5-btn'),
    advisorBanner: document.getElementById('advisorBanner'),
    advisorProvisional: document.getElementById('advisorProvisional'),
    advisorProgressText: document.getElementById('advisorProgressText'),
    advisorUpdateBtn: document.getElementById('advisorUpdateBtn'),
    advisorFeedback: document.getElementById('advisorFeedback'),
    advisorList: document.getElementById('advisorList'),
    advisorEmptyState: document.getElementById('advisorEmptyState'),
    advisorPagination: document.getElementById('advisorPagination'),
    advisorLimitSelect: document.getElementById('advisorLimitSelect'),
    advisorLoadMoreBtn: document.getElementById('advisorLoadMoreBtn'),

    // Generator controls & results
    regionInput: document.getElementById('regionInput'),
    regionPreset: document.getElementById('regionPreset'),
    tailInput: document.getElementById('tailInput'),
    clearTailBtn: document.getElementById('clearTailBtn'),
    inputTailStatus: document.getElementById('inputTailStatus'),
    exampleButtons: document.querySelectorAll('.quick-examples .chip-btn'),

    excludeInput: document.getElementById('excludeInput'),
    excludeAddBtn: document.getElementById('excludeAddBtn'),
    excludeTags: document.getElementById('excludeTags'),
    prefSummary: document.getElementById('prefSummary'),
    clearPrefsBtn: document.getElementById('clearPrefsBtn'),

    ruleSequentialSelect: document.getElementById('ruleSequentialSelect'),
    hideExcluded: document.getElementById('hideExcluded'),
    showOnlyCompliant: document.getElementById('showOnlyCompliant'),
    generatorOnlyRows: document.querySelectorAll('.generator-only'),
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
    copyCompliantBtn: document.getElementById('copyCompliantBtn'),
    exportCsvBtn: document.getElementById('exportCsvBtn'),
  };

  let state = loadState();
  let activeTab = 'advisor';
  let activeSubTab = 'tail6';
  let lastGenerationResult = null;
  let lastPreparedRows = [];
  let lastDegreeCount = 0;
  let displayedTail = '001010';
  let genPrefTimer = null;
  let toastTimer = null;
  let templateDebounceTimer = null;
  let substringDebounceTimer = null;
  let advisorBlockMessage = null;
  let submittedInput = null;
  let lastRenderedResults = null;
  let lastRenderedSubTab = null;
  let lastRenderedSort5 = null;

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return Prefs.deserialize(raw);
    } catch (_err) {
      return Prefs.createDefaultState();
    }
  }

  function saveState(nextState) {
    try {
      window.localStorage.setItem(STORAGE_KEY, Prefs.serialize(nextState));
    } catch (_err) {
      // ignore storage errors
    }
  }

  function createFallbackRunner() {
    return Scheduler.createLocalRunner({
      Ranking,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id),
      now: () => Date.now(),
    });
  }

  function createPrimaryRunner() {
    if (
      typeof window.Worker === 'function' &&
      typeof window.Blob === 'function' &&
      typeof window.URL !== 'undefined' &&
      typeof window.URL.createObjectURL === 'function'
    ) {
      const source = Scheduler.buildWorkerSource(Scoring.factory, Ranking.factory);
      return Scheduler.createWorkerRunner({
        source,
        WorkerCtor: window.Worker,
        BlobCtor: window.Blob,
        URLApi: window.URL,
      });
    }
    return createFallbackRunner();
  }

  let schedulerView = null;
  const scheduler = Scheduler.createScheduler({
    createRunner: createPrimaryRunner,
    createFallbackRunner,
    onChange(view) {
      schedulerView = view;
      if (activeTab === 'advisor') {
        renderAdvisorResults();
      }
    },
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id),
    debounceMs: 300,
    provisionalMs: 3000,
    limit: 20,
  });
  schedulerView = scheduler.getView();

  function dispatch(action) {
    const prevIdentical = state.preferences.identical;
    state = Prefs.reduce(state, action);
    saveState(state);
    if (prevIdentical !== 5 && state.preferences.identical === 5 && activeSubTab !== 'tail5') {
      activeSubTab = 'tail5';
      els.subTabTail6.classList.remove('active');
      els.subTabTail5.classList.add('active');
      els.subTabTail6.setAttribute('aria-selected', 'false');
      els.subTabTail5.setAttribute('aria-selected', 'true');
    }
    renderControls();
    refreshAdvisor();
  }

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

  function getAdvisorRules() {
    const seqVal = Number(els.ruleSequentialSelect.value);
    return {
      forbidSequential: seqVal > 0,
      minSequentialRun: seqVal > 0 ? seqVal : 4,
    };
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

  function syncRegionControls(region) {
    if (document.activeElement !== els.advisorRegionInput) {
      els.advisorRegionInput.value = region;
    }
    if (document.activeElement !== els.regionInput) {
      els.regionInput.value = region;
    }
    const matched = Rules.REGION_PRESETS.some((p) => p.code === region);
    els.advisorRegionPreset.value = matched ? region : '';
    els.regionPreset.value = matched ? region : '';
  }

  function showToast(message, target = 'auto') {
    const el =
      target === 'advisor' || (target === 'auto' && activeTab === 'advisor')
        ? els.advisorFeedback
        : els.resultsFeedback;
    el.textContent = message;
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2600);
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
    try {
      document.execCommand('copy');
      showToast(`已复制${label}`);
    } catch (_err) {
      showToast('复制失败，请手动复制');
    }
    document.body.removeChild(ta);
  }

  function getActiveAdvisorList() {
    if (!schedulerView || !schedulerView.results) return [];
    const key =
      activeSubTab === 'tail6'
        ? 'tail6'
        : state.sort5 === 'group'
          ? 'tail5group'
          : 'tail5best';
    const bucket = schedulerView.results[key];
    return bucket && Array.isArray(bucket.items) ? bucket.items : [];
  }

  function setPreviewSegments(region, assigned, tail, isTail5) {
    els.previewRegion.textContent = region;
    els.previewAssigned.textContent = assigned;
    const headLen = isTail5 ? 1 : 2;
    els.previewTailHead.textContent = tail.slice(0, headLen);
    els.previewTailRest.textContent = tail.slice(headLen);

    const assignedTitle = isTail5 ? '第9-11位：系统派发位' : '第9-10位：系统派发位';
    const tailTitle = isTail5
      ? '第12-16位：自选尾号（第16位为校验位）'
      : '第11-16位：自选尾号（第16位为校验位）';
    els.previewAssigned.title = assignedTitle;
    els.previewTailHead.title = tailTitle;
    els.previewTailRest.title = tailTitle;
    els.legendAssigned.textContent = isTail5 ? '9–11 系统派发' : '9–10 系统派发';
    els.legendTail.textContent = isTail5 ? '12–16 自选（末位校验）' : '11–16 自选（末位校验）';
  }

  function updateCardPreview() {
    if (activeTab === 'advisor') {
      const region = (state.region + '__').slice(0, 2);
      const isTail5 = activeSubTab === 'tail5';
      const list = !advisorBlockMessage ? getActiveAdvisorList() : [];
      if (list && list.length > 0) {
        const bestCard = list[0].bestCard;
        const tailLen = isTail5 ? 5 : 6;
        setPreviewSegments(
          region,
          bestCard.slice(8, 16 - tailLen),
          bestCard.slice(16 - tailLen),
          isTail5
        );
      } else {
        setPreviewSegments(
          region,
          isTail5 ? '???' : '??',
          isTail5 ? '_____' : '______',
          isTail5
        );
      }
      return;
    }

    const region = (Rules.sanitizeDigits(els.regionInput.value) + '__').slice(0, 2);
    const tailRaw = Rules.sanitizeDigits(displayedTail).replace(/\*/g, '?');
    const isTail5 = tailRaw.length === 5;
    if (isTail5) {
      setPreviewSegments(region, '???', tailRaw, true);
    } else {
      setPreviewSegments(region, '??', (tailRaw + '______').slice(0, 6), false);
    }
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
  // Controls Rendering
  // ========================

  function renderControls() {
    const presetKey = Prefs.activePreset(state);
    els.presetButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === presetKey);
    });

    syncRegionControls(state.region);

    els.cardHeadBtn.classList.toggle('active', state.cardHead);
    els.cardHeadBtn.setAttribute('aria-pressed', String(state.cardHead));

    const prefSet = new Set(state.preferences.digits);
    const exclSet = new Set(state.excluded);
    els.digitButtons.forEach((btn) => {
      const d = btn.dataset.digit;
      const isPref = prefSet.has(d);
      const isExcl = exclSet.has(d);
      btn.classList.toggle('active', isPref);
      btn.classList.toggle('excluded', isExcl);
      const status = isPref ? '已设为偏好' : isExcl ? '已排除' : '未选';
      btn.setAttribute('aria-label', `数字 ${d}，${status}`);
    });

    const p = state.preferences;
    els.patSingleRepeat.checked = p.singleRepeat;
    els.patIdentical.checked = p.identical !== null;
    if (p.identical !== null) {
      els.patIdenticalLen.value = String(p.identical);
    }
    els.patSequential.checked = p.straight;
    els.patPalindrome.checked = p.palindrome;

    // Template controls
    const isEditingTemplate = document.activeElement === els.patTemplateInput;
    if (p.template !== null) {
      els.patTemplate.checked = true;
      if (Prefs.TEMPLATES.includes(p.template)) {
        els.patTemplateType.value = p.template;
        if (!isEditingTemplate) {
          els.patTemplateInput.hidden = true;
          els.patTemplateHint.hidden = true;
        }
      } else {
        els.patTemplateType.value = 'custom';
        els.patTemplateInput.hidden = false;
        if (!isEditingTemplate) {
          els.patTemplateInput.value = p.template;
          els.patTemplateHint.hidden = true;
        }
      }
    } else {
      els.patTemplate.checked = false;
      if (!isEditingTemplate) {
        if (els.patTemplateType.value !== 'custom') {
          els.patTemplateInput.hidden = true;
          els.patTemplateHint.hidden = true;
        }
      }
    }

    // Substring controls
    const isEditingSub = document.activeElement === els.patSubstringInput;
    els.patSubstring.checked = p.substring.length > 0;
    if (!isEditingSub) {
      if (p.substring.length > 0) {
        els.patSubstringInput.value = p.substring;
      } else if (presetKey !== null || (!Prefs.hasPreferences(p) && !state.cardHead)) {
        // Sync cleared substring on preset switch or clearPreferences
        if (p.substring === '' && els.patSubstringInput.value !== '' && !els.patSubstring.checked) {
          // Only clear if preset explicitly replaced it; keep user's typed draft on manual uncheck
        }
      }
    }
  }

  function clearPendingInputTimersAndSync(nextSubVal) {
    if (templateDebounceTimer) {
      clearTimeout(templateDebounceTimer);
      templateDebounceTimer = null;
    }
    if (substringDebounceTimer) {
      clearTimeout(substringDebounceTimer);
      substringDebounceTimer = null;
    }
    els.patTemplateHint.hidden = true;
    if (typeof nextSubVal === 'string') {
      els.patSubstringInput.value = nextSubVal;
    }
  }

  // ========================
  // Strategy Advisor Calculation & Minimal Results (T06)
  // ========================

  function refreshAdvisor() {
    if (activeTab !== 'advisor') return;

    if (!/^\d{2}$/.test(state.region)) {
      advisorBlockMessage = '请输入 2 位地区位';
      scheduler.request(null);
      renderAdvisorResults();
      return;
    }

    if (!Prefs.hasPreferences(state.preferences)) {
      advisorBlockMessage = '请先选择偏好（偏好数字、排列模式或必含子串）';
      scheduler.request(null);
      renderAdvisorResults();
      return;
    }

    if (Prefs.findConflicts(state.preferences, state.excluded).length > 0) {
      advisorBlockMessage = '无可用组合，请更改偏好';
      scheduler.request(null);
      renderAdvisorResults();
      return;
    }

    advisorBlockMessage = null;
    const reqInput = {
      region: state.region,
      preferences: JSON.parse(JSON.stringify(state.preferences)),
      excluded: state.excluded.slice(),
      rules: getAdvisorRules(),
    };
    submittedInput = reqInput;
    scheduler.request(reqInput);
  }

  function buildStrategyTip() {
    if (activeSubTab === 'tail6') {
      els.advisorStrategyTip.className = 'strategy-tip tip-sniper';
      els.advisorStrategyTip.innerHTML =
        '<strong>🎯 6位精准狙击实战提示：</strong>每个 6 位尾号全部合法组合只有 <strong>10 个</strong>，App 第一屏即展示全空间。<strong>请勿对同一个 6 位尾号反复点「换一组」</strong>，建议把每日 5 次机会分配给下方前 5 个不同尾号。';
    } else {
      els.advisorStrategyTip.className = 'strategy-tip tip-wide';
      els.advisorStrategyTip.innerHTML =
        '<strong>🌐 5位广域抗占用实战提示：</strong>每个 5 位尾号对应 <strong>100 个</strong>合法卡号，热门地区极品被抢时可用作兜底。可在同一尾号下连续点击「换一组」做不重复抽样（每日 5 次最多看 50 个）。';
    }
  }

  function renderAdvisorCard(item, index, degreeCount, inputSnapshot) {
    const assignedLen = item.cardCount === 100 ? 3 : 2;
    const card = document.createElement('article');
    card.className = 'strategy-card' + (index === 0 ? ' is-top' : '');

    const head = document.createElement('div');
    head.className = 'strategy-card-head';

    const leftHead = document.createElement('div');
    leftHead.className = 'strategy-rank-tail';
    const rankBadge = document.createElement('span');
    rankBadge.className = 'rank-badge';
    rankBadge.textContent = `#${item.rank}`;

    const tailCode = document.createElement('span');
    tailCode.className = 'strategy-tail-code';
    tailCode.textContent = item.tail;
    leftHead.append(rankBadge, tailCode);
    head.appendChild(leftHead);

    if (item.tied > 1) {
      const tieBadge = document.createElement('span');
      tieBadge.className = 'score-badge';
      tieBadge.textContent = `同分 ${item.tied} 个`;
      head.appendChild(tieBadge);
    }

    const showcase = document.createElement('div');
    showcase.className = 'strategy-showcase';
    const showcaseLabel = document.createElement('span');
    showcaseLabel.className = 'showcase-label';
    showcaseLabel.textContent = '★ 本组最佳 →';
    const cardSeg = buildSegmentedCardCell(item.bestCard, assignedLen);
    showcase.append(showcaseLabel, cardSeg);

    card.append(head, showcase);

    const cardScore = Scoring.scoreCard(
      item.bestCard,
      inputSnapshot.preferences,
      inputSnapshot.excluded
    );
    if (cardScore.tags.length > 0) {
      const tagsRow = document.createElement('div');
      tagsRow.className = 'highlight-tags';
      cardScore.tags.forEach((tagText) => {
        const tag = document.createElement('span');
        tag.className = 'highlight-tag';
        tag.textContent = tagText;
        tagsRow.appendChild(tag);
      });
      card.appendChild(tagsRow);
    }

    const summary = document.createElement('div');
    summary.className = 'strategy-summary';
    if (item.cardCount === 10 && Array.isArray(item.distribution)) {
      summary.textContent = item.distribution
        .map((d) =>
          d.zero
            ? `零分 ×${d.count}`
            : `${Scoring.formatScore(d, degreeCount, { compact: true })} ×${d.count}`
        )
        .join(' ｜ ');
    } else {
      const bestText = `最佳 ${Scoring.formatScore(item.best, degreeCount, { compact: true })} ×${item.bestCount}`;
      const meanHits = (item.sumHits / item.cardCount).toFixed(2);
      const meanPct =
        degreeCount > 0
          ? ` · ${Math.round((item.sumDegree * 100) / (8 * degreeCount * item.cardCount))}%`
          : '';
      const meanText = `整组均值 ${meanHits}项${meanPct}`;
      summary.textContent =
        state.sort5 === 'group' ? `${meanText} ｜ ${bestText}` : `${bestText} ｜ ${meanText}`;
    }
    card.appendChild(summary);

    const actions = document.createElement('div');
    actions.className = 'strategy-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn-secondary btn-copy-tail';
    copyBtn.textContent = '复制号码';
    copyBtn.addEventListener('click', () => copyText(item.tail, `尾号 ${item.tail}`));

    const inspectBtn = document.createElement('button');
    inspectBtn.type = 'button';
    inspectBtn.className = 'btn-primary-soft btn-view-all';
    inspectBtn.textContent = `查看全部 ${item.cardCount} 个 →`;
    inspectBtn.addEventListener('click', () => {
      els.tailInput.value = item.tail;
      if (inputSnapshot.region !== state.region) {
        state = Prefs.reduce(state, { type: 'setRegion', region: inputSnapshot.region });
        saveState(state);
        syncRegionControls(state.region);
      }
      tailController.set(item.tail);
      switchTab('generator');
    });

    actions.append(copyBtn, inspectBtn);
    card.appendChild(actions);

    return card;
  }

  function clearAdvisorList() {
    els.advisorList.innerHTML = '';
    lastRenderedResults = null;
    lastRenderedSubTab = null;
    lastRenderedSort5 = null;
  }

  function renderAdvisorResults() {
    buildStrategyTip();

    const isTail5 = activeSubTab === 'tail5';
    els.sort5Toggle.hidden = !isTail5;
    els.sort5Buttons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sort === state.sort5);
    });

    // 1. Conflict / input block (highest priority)
    if (advisorBlockMessage) {
      clearAdvisorList();
      els.advisorBanner.hidden = true;
      els.advisorProvisional.hidden = true;
      els.advisorPagination.hidden = true;
      els.advisorSubtitle.textContent = '';
      els.advisorEmptyState.querySelector('p').textContent = advisorBlockMessage;
      els.advisorEmptyState.hidden = false;
      updateCardPreview();
      return;
    }

    // 2. Identical 5 on 6-digit tab
    if (state.preferences.identical === 5 && activeSubTab === 'tail6') {
      clearAdvisorList();
      els.advisorBanner.hidden = true;
      els.advisorProvisional.hidden = true;
      els.advisorPagination.hidden = true;
      els.advisorSubtitle.textContent = '';
      els.advisorEmptyState.querySelector('p').textContent = '五连需使用 5 位尾号';
      els.advisorEmptyState.hidden = false;
      updateCardPreview();
      return;
    }

    const v = schedulerView;
    if (!v) return;

    // 3. Error
    if (v.error) {
      clearAdvisorList();
      els.advisorBanner.textContent = `计算失败：${v.error}`;
      els.advisorBanner.hidden = false;
      els.advisorProvisional.hidden = true;
      els.advisorPagination.hidden = true;
      els.advisorSubtitle.textContent = '';
      els.advisorEmptyState.hidden = true;
      updateCardPreview();
      return;
    }

    const pct =
      v.progress && v.progress.total > 0
        ? Math.floor((v.progress.done * 100) / v.progress.total)
        : 0;

    // 4. Waiting / computing
    if (v.phase === 'waiting' || v.phase === 'computing') {
      clearAdvisorList();
      els.advisorBanner.hidden = true;
      els.advisorProvisional.hidden = true;
      els.advisorPagination.hidden = true;
      els.advisorSubtitle.textContent =
        v.phase === 'computing' && v.progress ? `计算中…（${pct}%）` : '计算中…';
      els.advisorEmptyState.querySelector('p').textContent = '计算中…';
      els.advisorEmptyState.hidden = false;
      updateCardPreview();
      return;
    }

    const listKey =
      activeSubTab === 'tail6'
        ? 'tail6'
        : state.sort5 === 'group'
          ? 'tail5group'
          : 'tail5best';
    const bucket = v.results ? v.results[listKey] : null;
    const items = bucket && Array.isArray(bucket.items) ? bucket.items : [];
    const totalCount = bucket ? bucket.total : 0;
    const inputSnap = submittedInput || {
      region: state.region,
      preferences: state.preferences,
      excluded: state.excluded,
    };

    // Provisional bar
    if (v.phase === 'provisional') {
      els.advisorProvisional.hidden = false;
      els.advisorProgressText.textContent = `临时排名 · 已完成 ${pct}%`;
      if (v.finalReady) {
        els.advisorUpdateBtn.hidden = false;
        els.advisorUpdateBtn.textContent = '最终排名已就绪，点击更新';
      } else if (v.updateAvailable && v.updateAvailable[listKey]) {
        els.advisorUpdateBtn.hidden = false;
        els.advisorUpdateBtn.textContent = '有更高排名结果，点击更新';
      } else {
        els.advisorUpdateBtn.hidden = true;
      }
    } else {
      els.advisorProvisional.hidden = true;
    }

    // Empty check
    if (v.phase === 'final' && totalCount === 0) {
      clearAdvisorList();
      els.advisorBanner.hidden = true;
      els.advisorPagination.hidden = true;
      els.advisorSubtitle.textContent = '';
      els.advisorEmptyState.querySelector('p').textContent = '无可用组合，请更改偏好';
      els.advisorEmptyState.hidden = false;
      updateCardPreview();
      return;
    }

    if (items.length === 0) {
      clearAdvisorList();
      els.advisorBanner.hidden = true;
      els.advisorPagination.hidden = true;
      els.advisorSubtitle.textContent = '计算中…';
      els.advisorEmptyState.querySelector('p').textContent = '计算中…';
      els.advisorEmptyState.hidden = false;
      updateCardPreview();
      return;
    }

    // Subtitle
    const poolLabel = activeSubTab === 'tail6' ? '6位精准（10个/组）' : '5位广域（100个/组）';
    els.advisorSubtitle.textContent = `地区位 ${inputSnap.region} · ${poolLabel} · 共 ${totalCount} 个尾号参与排名`;

    // Banners (non-blocking)
    if (!Prefs.isSatisfiable(inputSnap.preferences)) {
      els.advisorBanner.textContent = '所选偏好两两不冲突，但无法同时满足，请更改偏好';
      els.advisorBanner.hidden = false;
    } else if (v.phase === 'final' && v.results && v.results.templateMatched === false) {
      els.advisorBanner.textContent =
        inputSnap.excluded.length > 0 ? '无可用组合，请更改偏好' : '当前地区位无可用组合';
      els.advisorBanner.hidden = false;
    } else {
      els.advisorBanner.hidden = true;
    }

    els.advisorEmptyState.hidden = true;

    // Redraw list only when results object, subTab, or sort5 changes
    if (
      lastRenderedResults !== v.results ||
      lastRenderedSubTab !== activeSubTab ||
      lastRenderedSort5 !== state.sort5
    ) {
      els.advisorList.innerHTML = '';
      const frag = document.createDocumentFragment();
      const degreeCount = v.results ? v.results.degreeCount : 0;
      items.forEach((item, idx) => {
        frag.appendChild(renderAdvisorCard(item, idx, degreeCount, inputSnap));
      });
      els.advisorList.appendChild(frag);
      lastRenderedResults = v.results;
      lastRenderedSubTab = activeSubTab;
      lastRenderedSort5 = state.sort5;
      updateCardPreview();
    }

    // Pagination controls
    els.advisorPagination.hidden = false;
    const canPage = v.phase === 'final' && !v.pageBusy;
    els.advisorLimitSelect.disabled = !canPage;
    els.advisorLoadMoreBtn.disabled = !canPage;
    if (v.limit === 20 || v.limit === 50 || v.limit === 100) {
      els.advisorLimitSelect.value = String(v.limit);
    }
    els.advisorLoadMoreBtn.hidden = items.length >= totalCount;
  }

  // ========================
  // Generator Tab Logic
  // ========================

  function cancelPendingGenPrefRefresh() {
    if (genPrefTimer !== null) {
      window.clearTimeout(genPrefTimer);
      genPrefTimer = null;
    }
  }

  function scheduleGenPrefRefresh() {
    cancelPendingGenPrefRefresh();
    genPrefTimer = window.setTimeout(() => {
      genPrefTimer = null;
      if (activeTab === 'generator') {
        renderGeneratorResults();
      }
    }, Generator.DEBOUNCE_MS);
  }

  function renderGeneratorMeta() {
    els.excludeTags.innerHTML = '';
    const frag = document.createDocumentFragment();
    state.excluded.forEach((d) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'exclude-tag';
      btn.textContent = `${d}×`;
      btn.setAttribute('aria-label', `移除排除数字 ${d}`);
      btn.addEventListener('click', () => {
        state = Prefs.reduce(state, { type: 'removeExcluded', digit: d });
        saveState(state);
        renderControls();
        renderGeneratorMeta();
        scheduleGenPrefRefresh();
      });
      frag.appendChild(btn);
    });
    els.excludeTags.appendChild(frag);

    const summary = Generator.summarizePreferences(state.preferences);
    els.prefSummary.textContent = summary || '当前没有偏好';
    els.clearPrefsBtn.disabled = !summary;
  }

  const tailController = Generator.createTailController({
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id),
    delayMs: Generator.DEBOUNCE_MS,
    validate: (v) => {
      const mode = detectTailMode(v);
      return Boolean(mode && Rules.generateCandidates({ mode, region: '01', tail: v }).ok);
    },
    onCommit: (v) => {
      cancelPendingGenPrefRefresh();
      displayedTail = v;
      if (activeTab === 'generator') {
        updateCardPreview();
        renderGeneratorResults();
      }
    },
    onPending: (v, reason) => {
      if (reason === 'waiting') return;
      cancelPendingGenPrefRefresh();
      displayedTail = v;
      if (activeTab === 'generator') {
        updateCardPreview();
        renderGeneratorResults();
      }
    },
  });

  function renderInputTailAlert(res) {
    const el = els.inputTailStatus;
    if (!res.ok) {
      el.className = 'inline-alert is-error';
      el.textContent = res.error;
      el.hidden = false;
      return;
    }

    if (res.wildcardCount > 0) {
      el.className = 'inline-alert is-ok';
      el.textContent = `已展开 ${res.wildcardCount} 个通配符，共推算 ${res.luhnMatchCount} 个通过 Luhn 校验的候选卡号（其中 ${res.compliantCount} 个符合当前规则）。`;
      el.hidden = false;
      return;
    }

    if (res.inputTailCheck && !res.inputTailCheck.passed) {
      el.className = 'inline-alert is-warn';
      const reasons = res.inputTailCheck.violations.map((v) => v.message).join('；');
      el.textContent = `自选尾号本身触发规则拦截：${reasons}。取消勾选「仅显示完全合规的卡号」可查看明细。`;
      el.hidden = false;
      return;
    }

    el.className = 'inline-alert is-ok';
    el.textContent = `自选尾号合规，以下 ${res.compliantCount} 个完整卡号均通过 Luhn 校验与中行规则。`;
    el.hidden = false;
  }

  function renderGeneratorResults() {
    cancelPendingGenPrefRefresh();
    const region = els.regionInput.value;
    const cleanTail = Rules.sanitizeDigits(displayedTail).replace(/\*/g, '?');
    const mode = detectTailMode(cleanTail);
    const rules = getRuleOptions();

    const res = mode
      ? Rules.generateCandidates({ mode, region, tail: cleanTail, rules })
      : {
          ok: false,
          error: `请输入 5 位或 6 位自选尾号（当前 ${cleanTail.length} 位）`,
          candidates: [],
        };
    lastGenerationResult = res;
    renderInputTailAlert(res);

    if (!res.ok) {
      lastPreparedRows = [];
      lastDegreeCount = 0;
      els.statEnumerated.textContent = '0';
      els.statLuhn.textContent = '0';
      els.statCompliant.textContent = '0';
      els.statFiltered.textContent = '0';
      els.resultsTbody.innerHTML = '';
      els.resultsTableWrap.hidden = true;
      els.emptyState.querySelector('p').textContent = '暂无符合当前条件的卡号结果。';
      els.emptyState.hidden = false;
      els.resultsSubtitle.textContent = res.error;
      return;
    }

    els.statEnumerated.textContent = String(res.totalEnumerated);
    els.statLuhn.textContent = String(res.luhnMatchCount);
    els.statCompliant.textContent = String(res.compliantCount);
    els.statFiltered.textContent = String(res.filteredOutCount);

    const hideNonCompliant = els.showOnlyCompliant.checked;
    const hideExcluded = els.hideExcluded.checked;
    const prep = Generator.prepareRows(res.candidates, {
      preferences: state.preferences,
      excluded: state.excluded,
      hideNonCompliant,
      hideExcluded,
    });
    lastPreparedRows = prep.rows;
    lastDegreeCount = prep.degreeCount;
    els.thMatch.hidden = !prep.scored;

    els.resultsSubtitle.textContent = `地区号 ${res.region} · 共 ${res.luhnMatchCount} 个 Luhn 成立卡号，当前显示 ${prep.rows.length} 条`;

    els.resultsTbody.innerHTML = '';
    if (prep.rows.length === 0) {
      els.resultsTableWrap.hidden = true;
      let msg = '暂无符合当前条件的卡号结果。';
      if (hideNonCompliant && prep.hiddenByRules === res.candidates.length && res.candidates.length > 0) {
        msg = '当前尾号触发中行规则，所有号码已隐藏。取消勾选「仅显示完全合规的卡号」查看明细。';
      } else if (hideExcluded && prep.hiddenByExcluded > 0) {
        msg = '剩余号码含排除数字，已隐藏。取消勾选「隐藏含排除数字号码」查看。';
      }
      els.emptyState.querySelector('p').textContent = msg;
      els.emptyState.hidden = false;
      return;
    }

    els.resultsTableWrap.hidden = false;
    els.emptyState.hidden = true;

    const frag = document.createDocumentFragment();
    prep.rows.forEach((row, index) => {
      const item = row.candidate;
      const isExcluded = row.excludedFound.length > 0;
      const tr = document.createElement('tr');
      if (!item.passedRules) tr.classList.add('row-filtered');
      if (isExcluded) tr.classList.add('row-excluded');

      const tdIdx = document.createElement('td');
      tdIdx.textContent = String(index + 1);

      const tdCard = document.createElement('td');
      tdCard.appendChild(buildSegmentedCardCell(item.cardNumber, item.segments.assigned.length));

      const tdStatus = document.createElement('td');
      const pillsWrap = document.createElement('div');
      pillsWrap.className = 'status-pills';

      if (!item.passedRules) {
        const failPill = document.createElement('span');
        failPill.className = 'pill pill-fail';
        failPill.textContent = '规则拦截';
        pillsWrap.appendChild(failPill);
      }
      if (isExcluded) {
        const exclPill = document.createElement('span');
        exclPill.className = 'pill pill-excluded';
        exclPill.textContent = `含排除数字 ${row.excludedFound.join('、')}`;
        pillsWrap.appendChild(exclPill);
      }
      if (item.passedRules && !isExcluded) {
        const passPill = document.createElement('span');
        passPill.className = 'pill pill-pass';
        passPill.textContent = '合规推荐';
        pillsWrap.appendChild(passPill);
      }
      tdStatus.appendChild(pillsWrap);

      if (!item.passedRules && item.violations.length > 0) {
        const note = document.createElement('div');
        note.className = 'violation-note';
        note.textContent = item.violations.map((v) => v.message).join('；');
        tdStatus.appendChild(note);
      }

      const tdAction = document.createElement('td');
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-mini-btn';
      copyBtn.textContent = '复制';
      copyBtn.addEventListener('click', () => copyText(item.cardNumber, `卡号 ${item.cardNumber}`));
      tdAction.appendChild(copyBtn);

      if (prep.scored) {
        const tdMatch = document.createElement('td');
        const cell = document.createElement('div');
        cell.className = 'match-cell';
        if (row.score.tags.length > 0) {
          const tagsEl = document.createElement('span');
          tagsEl.className = 'match-tags';
          tagsEl.textContent = row.score.tags.join(' · ');
          cell.appendChild(tagsEl);
        }
        const scoreEl = document.createElement('span');
        scoreEl.className = 'match-score' + (row.score.zero ? ' is-zero' : '');
        scoreEl.textContent = Scoring.formatScore(row.score, prep.degreeCount);
        cell.appendChild(scoreEl);
        tdMatch.appendChild(cell);
        tr.append(tdIdx, tdCard, tdMatch, tdStatus, tdAction);
      } else {
        tr.append(tdIdx, tdCard, tdStatus, tdAction);
      }

      frag.appendChild(tr);
    });

    els.resultsTbody.appendChild(frag);
  }

  function exportCsv() {
    if (!lastGenerationResult || !lastGenerationResult.ok || lastPreparedRows.length === 0) {
      showToast('当前没有可导出的卡号结果', 'generator');
      return;
    }

    const csv = Generator.buildCsv(lastPreparedRows, lastDegreeCount);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `boc-2233-${lastGenerationResult.region}-${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`已导出 ${lastPreparedRows.length} 条记录到 CSV`, 'generator');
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

    els.generatorOnlyRows.forEach((row) => {
      row.hidden = isAdvisor;
    });

    if (isAdvisor) {
      refreshAdvisor();
      renderAdvisorResults();
    } else {
      renderGeneratorMeta();
      updateCardPreview();
      renderGeneratorResults();
    }
  }

  function switchSubTab(subTab) {
    activeSubTab = subTab;
    const isTail6 = subTab === 'tail6';
    els.subTabTail6.classList.toggle('active', isTail6);
    els.subTabTail5.classList.toggle('active', !isTail6);
    els.subTabTail6.setAttribute('aria-selected', String(isTail6));
    els.subTabTail5.setAttribute('aria-selected', String(!isTail6));
    renderAdvisorResults();
  }

  function commitTemplateInput() {
    if (templateDebounceTimer) {
      clearTimeout(templateDebounceTimer);
      templateDebounceTimer = null;
    }
    const raw = els.patTemplateInput.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 8);
    els.patTemplateInput.value = raw;
    const norm = Prefs.normalizeTemplate(raw);
    if (norm) {
      els.patTemplateHint.hidden = true;
      dispatch({ type: 'setTemplate', value: norm });
    } else {
      els.patTemplateHint.hidden = raw.length === 0;
      dispatch({ type: 'setTemplate', value: null });
    }
  }

  function commitSubstringInput() {
    if (substringDebounceTimer) {
      clearTimeout(substringDebounceTimer);
      substringDebounceTimer = null;
    }
    const clean = Rules.sanitizeDigits(els.patSubstringInput.value).slice(0, 8);
    els.patSubstringInput.value = clean;
    dispatch({ type: 'setSubstring', value: clean });
  }

  function bindDigitButtons() {
    let lastPointerType = '';
    let pressTimer = null;
    let startX = 0;
    let startY = 0;
    let suppressNextClick = false;
    let activeBtn = null;

    function cancelLongPress() {
      if (pressTimer !== null) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
      activeBtn = null;
    }

    els.digitButtons.forEach((btn) => {
      const digit = btn.dataset.digit;

      btn.addEventListener('pointerdown', (e) => {
        lastPointerType = e.pointerType || '';
        suppressNextClick = false;
        if (lastPointerType === 'touch' || lastPointerType === 'pen') {
          cancelLongPress();
          activeBtn = btn;
          startX = e.clientX;
          startY = e.clientY;
          pressTimer = setTimeout(() => {
            pressTimer = null;
            if (activeBtn === btn) {
              suppressNextClick = true;
              activeBtn = null;
              dispatch({ type: 'toggleExcluded', digit });
            }
          }, 500);
        }
      });

      btn.addEventListener('pointermove', (e) => {
        if (pressTimer !== null && activeBtn === btn) {
          if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
            cancelLongPress();
          }
        }
      });

      btn.addEventListener('pointerup', () => {
        cancelLongPress();
      });

      btn.addEventListener('pointercancel', () => {
        cancelLongPress();
      });

      btn.addEventListener('keydown', () => {
        lastPointerType = '';
        suppressNextClick = false;
      });

      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (lastPointerType === 'touch' || lastPointerType === 'pen') {
          return;
        }
        dispatch({ type: 'toggleExcluded', digit });
      });

      btn.addEventListener('click', () => {
        if (suppressNextClick) {
          suppressNextClick = false;
          return;
        }
        dispatch({ type: 'toggleDigit', digit });
      });
    });
  }

  function bindEvents() {
    els.tabAdvisor.addEventListener('click', () => switchTab('advisor'));
    els.tabGenerator.addEventListener('click', () => switchTab('generator'));
    els.subTabTail6.addEventListener('click', () => switchSubTab('tail6'));
    els.subTabTail5.addEventListener('click', () => switchSubTab('tail5'));

    els.advisorUpdateBtn.addEventListener('click', () => {
      scheduler.applyLatest();
    });

    els.sort5Buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const sortVal = btn.dataset.sort;
        if (sortVal === 'best' || sortVal === 'group') {
          state = Prefs.reduce(state, { type: 'setSort5', value: sortVal });
          saveState(state);
          renderAdvisorResults();
        }
      });
    });

    els.advisorLimitSelect.addEventListener('change', () => {
      scheduler.setLimit(Number(els.advisorLimitSelect.value));
    });

    els.advisorLoadMoreBtn.addEventListener('click', () => {
      const cur = schedulerView ? schedulerView.limit : 20;
      scheduler.setLimit(cur + 20);
    });

    els.presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const presetKey = btn.dataset.preset;
        const p = Prefs.PRESETS[presetKey];
        if (!p) return;
        clearPendingInputTimersAndSync(p.substring);
        dispatch({ type: 'applyPreset', preset: presetKey });
      });
    });

    bindDigitButtons();

    els.cardHeadBtn.addEventListener('click', () => {
      dispatch({ type: 'toggleCardHead' });
    });

    els.clearDigitsBtn.addEventListener('click', () => {
      dispatch({ type: 'clearDigits' });
    });

    els.patSingleRepeat.addEventListener('change', () => {
      dispatch({ type: 'setFlag', key: 'singleRepeat', value: els.patSingleRepeat.checked });
    });

    els.patSequential.addEventListener('change', () => {
      dispatch({ type: 'setFlag', key: 'straight', value: els.patSequential.checked });
    });

    els.patPalindrome.addEventListener('change', () => {
      dispatch({ type: 'setFlag', key: 'palindrome', value: els.patPalindrome.checked });
    });

    els.patIdentical.addEventListener('change', () => {
      dispatch({
        type: 'setIdentical',
        value: els.patIdentical.checked ? Number(els.patIdenticalLen.value) : null,
      });
    });

    els.patIdenticalLen.addEventListener('change', () => {
      dispatch({ type: 'setIdentical', value: Number(els.patIdenticalLen.value) });
    });

    els.patTemplate.addEventListener('change', () => {
      if (!els.patTemplate.checked) {
        if (templateDebounceTimer) {
          clearTimeout(templateDebounceTimer);
          templateDebounceTimer = null;
        }
        els.patTemplateHint.hidden = true;
        dispatch({ type: 'setTemplate', value: null });
      } else if (els.patTemplateType.value === 'custom') {
        els.patTemplateInput.hidden = false;
        commitTemplateInput();
      } else {
        els.patTemplateInput.hidden = true;
        els.patTemplateHint.hidden = true;
        dispatch({ type: 'setTemplate', value: els.patTemplateType.value });
      }
    });

    els.patTemplateType.addEventListener('change', () => {
      const val = els.patTemplateType.value;
      if (val === 'custom') {
        els.patTemplateInput.hidden = false;
        els.patTemplateInput.focus();
        const norm = Prefs.normalizeTemplate(els.patTemplateInput.value);
        if (norm) {
          els.patTemplateHint.hidden = true;
          dispatch({ type: 'setTemplate', value: norm });
        }
      } else {
        if (templateDebounceTimer) {
          clearTimeout(templateDebounceTimer);
          templateDebounceTimer = null;
        }
        els.patTemplateInput.hidden = true;
        els.patTemplateHint.hidden = true;
        dispatch({ type: 'setTemplate', value: val });
      }
    });

    els.patTemplateInput.addEventListener('input', () => {
      els.patTemplateInput.value = els.patTemplateInput.value
        .replace(/[^a-zA-Z]/g, '')
        .toUpperCase()
        .slice(0, 8);
      if (templateDebounceTimer) clearTimeout(templateDebounceTimer);
      templateDebounceTimer = setTimeout(commitTemplateInput, 1000);
    });

    els.patTemplateInput.addEventListener('blur', () => {
      if (els.patTemplateType.value === 'custom') {
        commitTemplateInput();
      }
    });

    els.patSubstring.addEventListener('change', () => {
      if (!els.patSubstring.checked) {
        if (substringDebounceTimer) {
          clearTimeout(substringDebounceTimer);
          substringDebounceTimer = null;
        }
        dispatch({ type: 'setSubstring', value: '' });
      } else {
        const clean = Rules.sanitizeDigits(els.patSubstringInput.value).slice(0, 8);
        if (clean.length > 0) {
          dispatch({ type: 'setSubstring', value: clean });
        } else {
          els.patSubstringInput.focus();
        }
      }
    });

    els.patSubstringInput.addEventListener('input', () => {
      els.patSubstringInput.value = Rules.sanitizeDigits(els.patSubstringInput.value).slice(0, 8);
      if (substringDebounceTimer) clearTimeout(substringDebounceTimer);
      substringDebounceTimer = setTimeout(commitSubstringInput, 1000);
    });

    els.patSubstringInput.addEventListener('blur', commitSubstringInput);

    els.advisorRegionInput.addEventListener('input', () => {
      const clean = Rules.sanitizeDigits(els.advisorRegionInput.value).slice(0, 2);
      els.advisorRegionInput.value = clean;
      dispatch({ type: 'setRegion', region: clean });
    });

    els.advisorRegionPreset.addEventListener('change', () => {
      if (els.advisorRegionPreset.value) {
        dispatch({ type: 'setRegion', region: els.advisorRegionPreset.value });
      }
    });

    els.regionInput.addEventListener('input', () => {
      const clean = Rules.sanitizeDigits(els.regionInput.value).slice(0, 2);
      els.regionInput.value = clean;
      state = Prefs.reduce(state, { type: 'setRegion', region: clean });
      saveState(state);
      syncRegionControls(state.region);
      updateCardPreview();
      renderGeneratorResults();
    });

    els.regionPreset.addEventListener('change', () => {
      if (els.regionPreset.value) {
        state = Prefs.reduce(state, { type: 'setRegion', region: els.regionPreset.value });
        saveState(state);
        syncRegionControls(state.region);
        updateCardPreview();
        renderGeneratorResults();
      }
    });

    els.exampleButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.example || '';
        els.tailInput.value = val;
        tailController.set(val);
      });
    });

    els.tailInput.addEventListener('input', () => {
      tailController.input(els.tailInput.value);
    });

    els.clearTailBtn.addEventListener('click', () => {
      els.tailInput.value = '';
      els.tailInput.focus();
      tailController.clear();
    });

    function commitExcludeInput() {
      const digits = Rules.sanitizeDigits(els.excludeInput.value);
      els.excludeInput.value = '';
      if (!digits) return;
      state = Prefs.reduce(state, { type: 'addExcluded', digits });
      saveState(state);
      renderControls();
      renderGeneratorMeta();
      scheduleGenPrefRefresh();
    }

    els.excludeInput.addEventListener('input', () => {
      els.excludeInput.value = Rules.sanitizeDigits(els.excludeInput.value);
    });

    els.excludeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitExcludeInput();
      }
    });

    els.excludeAddBtn.addEventListener('click', commitExcludeInput);

    els.clearPrefsBtn.addEventListener('click', () => {
      clearPendingInputTimersAndSync('');
      state = Prefs.reduce(state, { type: 'clearPreferences' });
      saveState(state);
      renderControls();
      renderGeneratorMeta();
      scheduleGenPrefRefresh();
    });

    els.ruleSequentialSelect.addEventListener('change', () => {
      if (activeTab === 'advisor') {
        refreshAdvisor();
      } else {
        renderGeneratorResults();
      }
    });

    [els.hideExcluded, els.showOnlyCompliant].forEach((control) => {
      control.addEventListener('change', () => {
        if (activeTab === 'generator') {
          renderGeneratorResults();
        }
      });
    });

    els.copyCompliantBtn.addEventListener('click', () => {
      if (!lastGenerationResult || !lastGenerationResult.ok) {
        showToast('请先输入有效的地区位与尾号', 'generator');
        return;
      }
      const list = lastPreparedRows
        .filter((r) => r.candidate.passedRules)
        .map((r) => r.candidate.cardNumber);
      if (list.length === 0) {
        showToast('当前没有完全合规的卡号可复制', 'generator');
        return;
      }
      copyText(list.join('\n'), `全部 ${list.length} 个合规卡号`);
    });

    els.exportCsvBtn.addEventListener('click', exportCsv);
  }

  initRegionPresets();
  renderControls();
  bindEvents();
  switchTab('advisor');
})();
