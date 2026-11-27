(function () {
  'use strict';

  const Rules = window.BocCardRules;
  if (!Rules) {
    throw new Error('BocCardRules module failed to load.');
  }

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

    // Advisor controls
    presetButtons: document.querySelectorAll('.preset-chip'),
    advisorRegionInput: document.getElementById('advisorRegionInput'),
    advisorRegionPreset: document.getElementById('advisorRegionPreset'),
    digitPicker: document.getElementById('digitPicker'),
    digitButtons: document.querySelectorAll('#digitPicker .digit-btn'),
    clearDigitsBtn: document.getElementById('clearDigitsBtn'),
    patDensity: document.getElementById('patDensity'),
    patIdentical: document.getElementById('patIdentical'),
    patIdenticalLen: document.getElementById('patIdenticalLen'),
    patMotif: document.getElementById('patMotif'),
    patMotifType: document.getElementById('patMotifType'),
    patSequential: document.getElementById('patSequential'),
    patPalindrome: document.getElementById('patPalindrome'),
    patSubstring: document.getElementById('patSubstring'),
    patSubstringInput: document.getElementById('patSubstringInput'),
    runAdvisorBtn: document.getElementById('runAdvisorBtn'),

    // Advisor results
    advisorSubtitle: document.getElementById('advisorSubtitle'),
    subTabTail6: document.getElementById('subTabTail6'),
    subTabTail5: document.getElementById('subTabTail5'),
    advisorStrategyTip: document.getElementById('advisorStrategyTip'),
    advisorFeedback: document.getElementById('advisorFeedback'),
    advisorList: document.getElementById('advisorList'),
    advisorEmptyState: document.getElementById('advisorEmptyState'),

    // Generator controls & results
    regionInput: document.getElementById('regionInput'),
    regionPreset: document.getElementById('regionPreset'),
    tailInput: document.getElementById('tailInput'),
    clearTailBtn: document.getElementById('clearTailBtn'),
    inputTailStatus: document.getElementById('inputTailStatus'),
    exampleButtons: document.querySelectorAll('.quick-examples .chip-btn'),

    ruleIdentical: document.getElementById('ruleIdentical'),
    ruleSequentialSelect: document.getElementById('ruleSequentialSelect'),
    ruleScopeSelect: document.getElementById('ruleScopeSelect'),
    ruleForbid4: document.getElementById('ruleForbid4'),
    showOnlyCompliant: document.getElementById('showOnlyCompliant'),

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

  let activeTab = 'advisor';
  let activeSubTab = 'tail6';
  let lastStrategyResult = null;
  let lastGenerationResult = null;
  let toastTimer = null;

  const PRESETS = {
    geek01: {
      digits: ['0', '1'],
      density: true,
      identical: true,
      identicalLen: '4',
      motif: true,
      motifType: 'ABAB',
      sequential: false,
      palindrome: false,
      substring: false,
      substringVal: '',
      seqRule: '4',
    },
    lucky67: {
      digits: ['6', '7'],
      density: true,
      identical: true,
      identicalLen: '4',
      motif: false,
      motifType: 'any',
      sequential: false,
      palindrome: false,
      substring: false,
      substringVal: '',
      seqRule: '4',
    },
    straight: {
      digits: [],
      density: false,
      identical: false,
      identicalLen: '4',
      motif: false,
      motifType: 'any',
      sequential: true,
      palindrome: false,
      substring: false,
      substringVal: '',
      seqRule: '3',
    },
    sub520: {
      digits: ['7'],
      density: true,
      identical: true,
      identicalLen: '4',
      motif: false,
      motifType: 'any',
      sequential: false,
      palindrome: false,
      substring: true,
      substringVal: '520',
      seqRule: '4',
    },
  };

  function detectTailMode(tailValue) {
    const clean = Rules.sanitizeDigits(tailValue).replace(/\*/g, '?');
    if (clean.length === 5) return 'tail5_last';
    if (clean.length === 6) return 'tail6';
    return null;
  }

  function getRuleOptions() {
    const seqVal = Number(els.ruleSequentialSelect.value);
    return {
      forbidConsecutiveIdentical: els.ruleIdentical.checked,
      minIdenticalRun: 3,
      forbidSequential: seqVal > 0,
      minSequentialRun: seqVal > 0 ? seqVal : 3,
      ruleScope: els.ruleScopeSelect.value,
      forbidDigit4: els.ruleForbid4.checked,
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
    els.advisorRegionPreset.value = els.advisorRegionInput.value;
    els.regionPreset.value = els.regionInput.value;
  }

  function syncRegion(val) {
    const clean = Rules.sanitizeDigits(val).slice(0, 2);
    els.advisorRegionInput.value = clean;
    els.regionInput.value = clean;
    const matched = Rules.REGION_PRESETS.some((p) => p.code === clean);
    els.advisorRegionPreset.value = matched ? clean : '';
    els.regionPreset.value = matched ? clean : '';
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

  function updateCardPreview() {
    if (activeTab === 'advisor') {
      const region = (Rules.sanitizeDigits(els.advisorRegionInput.value) + '__').slice(0, 2);
      els.previewRegion.textContent = region;

      const list =
        lastStrategyResult && lastStrategyResult.ok ? lastStrategyResult[activeSubTab] : [];
      if (list && list.length > 0) {
        const best = list[0].bestCard;
        els.previewAssigned.textContent = best.assigned;
        els.previewTail.textContent =
          activeSubTab === 'tail5' ? best.customTail : best.customTail;
      } else {
        els.previewAssigned.textContent = '??';
        els.previewTail.textContent = activeSubTab === 'tail5' ? '_____' : '______';
      }
      return;
    }

    const region = (Rules.sanitizeDigits(els.regionInput.value) + '__').slice(0, 2);
    const tailRaw = Rules.sanitizeDigits(els.tailInput.value).replace(/\*/g, '?');
    const mode = detectTailMode(tailRaw);
    els.previewRegion.textContent = region;
    els.previewAssigned.textContent = '??';

    if (mode === 'tail5_last') {
      els.previewTail.textContent = '?' + tailRaw;
    } else {
      els.previewTail.textContent = (tailRaw + '______').slice(0, 6);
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
  // Strategy Advisor Logic
  // ========================

  function getSelectedDigits() {
    const digits = [];
    els.digitButtons.forEach((btn) => {
      if (btn.classList.contains('active')) {
        digits.push(btn.dataset.digit);
      }
    });
    return digits;
  }

  function clearPresetHighlight() {
    els.presetButtons.forEach((btn) => btn.classList.remove('active'));
  }

  function applyPreset(presetKey) {
    const p = PRESETS[presetKey];
    if (!p) return;

    els.presetButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === presetKey);
    });

    const digitSet = new Set(p.digits);
    els.digitButtons.forEach((btn) => {
      btn.classList.toggle('active', digitSet.has(btn.dataset.digit));
    });

    els.patDensity.checked = p.density;
    els.patIdentical.checked = p.identical;
    els.patIdenticalLen.value = p.identicalLen;
    els.patMotif.checked = p.motif;
    els.patMotifType.value = p.motifType;
    els.patSequential.checked = p.sequential;
    els.patPalindrome.checked = p.palindrome;
    els.patSubstring.checked = p.substring;
    els.patSubstringInput.value = p.substringVal;
    els.ruleSequentialSelect.value = p.seqRule;

    runAdvisor();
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

  function formatPoolSummary(item) {
    const s = item.stats;
    const parts = [];
    const pentaCount = s.pentaCount || 0;
    const quadOnlyCount = Math.max(0, (s.quadCount || 0) - pentaCount);
    if (pentaCount > 0) parts.push(`${pentaCount} 个五连`);
    if (quadOnlyCount > 0) parts.push(`${quadOnlyCount} 个四连`);
    if (s.tripleCount > 0) parts.push(`${s.tripleCount} 个三连`);
    if (s.motifHitCount > 0) parts.push(`${s.motifHitCount}/${item.totalPool} 含重复模式`);
    if (s.seqHitCount > 0) parts.push(`${s.seqHitCount}/${item.totalPool} 含顺子`);
    if (s.substrHitCount > 0) parts.push(`${s.substrHitCount}/${item.totalPool} 含指定子串`);
    if (s.maxDensity8 > 0) parts.push(`最高偏好密度 ${s.maxDensity8}/8`);
    return parts.join(' · ') || `${item.compliantCount}/${item.totalPool} 合规可用`;
  }

  function renderAdvisorResults() {
    buildStrategyTip();
    const res = lastStrategyResult;
    els.advisorList.innerHTML = '';

    if (!res || !res.ok) {
      els.advisorSubtitle.textContent = res ? res.error : '请输入有效的 2 位地区号';
      els.advisorEmptyState.hidden = false;
      updateCardPreview();
      return;
    }

    const list = res[activeSubTab] || [];
    const poolLabel = activeSubTab === 'tail6' ? '6位精准（10个/组）' : '5位广域（100个/组）';
    els.advisorSubtitle.textContent = `地区位 ${res.region} · ${poolLabel} · 已按多维命中率排序，为您精选 Top ${list.length}`;

    if (list.length === 0) {
      els.advisorEmptyState.hidden = false;
      updateCardPreview();
      return;
    }

    els.advisorEmptyState.hidden = true;
    const frag = document.createDocumentFragment();

    list.forEach((item, index) => {
      const card = document.createElement('article');
      card.className = 'strategy-card' + (index === 0 ? ' is-top' : '');

      const head = document.createElement('div');
      head.className = 'strategy-card-head';

      const leftHead = document.createElement('div');
      leftHead.className = 'strategy-rank-tail';
      const rankBadge = document.createElement('span');
      rankBadge.className = 'rank-badge';
      rankBadge.textContent = `#${index + 1}`;

      const tailCode = document.createElement('span');
      tailCode.className = 'strategy-tail-code';
      tailCode.textContent = item.tail;

      leftHead.append(rankBadge, tailCode);

      const scoreBadge = document.createElement('span');
      scoreBadge.className = 'score-badge';
      scoreBadge.textContent = `综合分 ${item.score}`;

      head.append(leftHead, scoreBadge);

      // Best card showcase
      const showcase = document.createElement('div');
      showcase.className = 'strategy-showcase';

      const showcaseLabel = document.createElement('span');
      showcaseLabel.className = 'showcase-label';
      showcaseLabel.textContent = `★ 派发 ${item.bestCard.assigned} →`;

      const cardSeg = buildSegmentedCardCell(
        item.bestCard.cardNumber,
        item.bestCard.assigned.length
      );

      showcase.append(showcaseLabel, cardSeg);

      // Highlight tags
      const tagsRow = document.createElement('div');
      tagsRow.className = 'highlight-tags';
      item.highlights.forEach((tagText) => {
        const tag = document.createElement('span');
        tag.className = 'highlight-tag';
        tag.textContent = tagText;
        tagsRow.appendChild(tag);
      });

      // Pool summary
      const summary = document.createElement('div');
      summary.className = 'strategy-summary';
      summary.textContent = `号池表现：${formatPoolSummary(item)}`;

      // Actions
      const actions = document.createElement('div');
      actions.className = 'strategy-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn-secondary';
      copyBtn.textContent = '复制尾号';
      copyBtn.addEventListener('click', () => copyText(item.tail, `尾号 ${item.tail}`));

      const inspectBtn = document.createElement('button');
      inspectBtn.type = 'button';
      inspectBtn.className = 'btn-primary-soft';
      inspectBtn.textContent = `在尾号推算中查看全部 ${item.totalPool} 个 →`;
      inspectBtn.addEventListener('click', () => {
        els.tailInput.value = item.tail;
        syncRegion(res.region);
        switchTab('generator');
      });

      actions.append(copyBtn, inspectBtn);

      card.append(head, showcase, tagsRow, summary, actions);
      frag.appendChild(card);
    });

    els.advisorList.appendChild(frag);
    updateCardPreview();
  }

  function runAdvisor() {
    const region = els.advisorRegionInput.value;
    const preferredDigits = getSelectedDigits();
    const requiredSubstring = Rules.sanitizeDigits(els.patSubstringInput.value);
    const rules = getRuleOptions();

    lastStrategyResult = Rules.recommendStrategies({
      region,
      preferredDigits,
      excludedDigits: rules.forbidDigit4 ? ['4'] : [],
      requiredSubstring,
      patterns: {
        density: els.patDensity.checked,
        identical: els.patIdentical.checked,
        identicalLen: Number(els.patIdenticalLen.value),
        motif: els.patMotif.checked,
        motifType: els.patMotifType.value,
        sequential: els.patSequential.checked,
        palindrome: els.patPalindrome.checked,
        substring: els.patSubstring.checked && requiredSubstring.length > 0,
      },
      rules,
      limit: 12,
    });

    renderAdvisorResults();
  }

  // ========================
  // Generator Tab Logic
  // ========================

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
      el.textContent = `自选尾号本身触发规则拦截：${reasons}。下表仍列出 Luhn 成立的组合供参考。`;
      el.hidden = false;
      return;
    }

    if (res.filteredOutCount > 0) {
      el.className = 'inline-alert is-ok';
      el.textContent = `自选尾号本身合规！但有 ${res.filteredOutCount} 组在拼接第 9–10/11 位或地区位边界后触发了拦截规则，已为您标出。`;
      el.hidden = false;
      return;
    }

    el.className = 'inline-alert is-ok';
    el.textContent = `自选尾号合规，以下 ${res.compliantCount} 个完整卡号均已通过 Luhn 校验与附加规则检测。`;
    el.hidden = false;
  }

  function renderGeneratorResults() {
    const region = els.regionInput.value;
    const tail = els.tailInput.value;
    const cleanTail = Rules.sanitizeDigits(tail).replace(/\*/g, '?');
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
      els.statEnumerated.textContent = '0';
      els.statLuhn.textContent = '0';
      els.statCompliant.textContent = '0';
      els.statFiltered.textContent = '0';
      els.resultsTbody.innerHTML = '';
      els.resultsTableWrap.hidden = true;
      els.emptyState.hidden = false;
      els.resultsSubtitle.textContent = res.error;
      return;
    }

    els.statEnumerated.textContent = String(res.totalEnumerated);
    els.statLuhn.textContent = String(res.luhnMatchCount);
    els.statCompliant.textContent = String(res.compliantCount);
    els.statFiltered.textContent = String(res.filteredOutCount);

    const onlyCompliant = els.showOnlyCompliant.checked;
    const visibleRows = onlyCompliant
      ? res.candidates.filter((c) => c.passedRules)
      : res.candidates;

    els.resultsSubtitle.textContent = `地区号 ${res.region} · 共 ${res.luhnMatchCount} 个 Luhn 成立卡号，当前显示 ${visibleRows.length} 条`;

    els.resultsTbody.innerHTML = '';
    if (visibleRows.length === 0) {
      els.resultsTableWrap.hidden = true;
      els.emptyState.hidden = false;
      return;
    }

    els.resultsTableWrap.hidden = false;
    els.emptyState.hidden = true;

    const frag = document.createDocumentFragment();
    visibleRows.forEach((item, index) => {
      const tr = document.createElement('tr');
      if (!item.passedRules) {
        tr.className = 'row-filtered';
      }

      const tdIdx = document.createElement('td');
      tdIdx.textContent = String(index + 1);

      const tdCard = document.createElement('td');
      tdCard.appendChild(buildSegmentedCardCell(item.cardNumber, item.segments.assigned.length));

      const tdAssigned = document.createElement('td');
      tdAssigned.className = 'card-mono';
      tdAssigned.textContent = item.segments.assigned;

      const tdStatus = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = item.passedRules ? 'pill pill-pass' : 'pill pill-fail';
      pill.textContent = item.passedRules ? '合规推荐' : '规则拦截';
      tdStatus.appendChild(pill);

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

      tr.append(tdIdx, tdCard, tdAssigned, tdStatus, tdAction);
      frag.appendChild(tr);
    });

    els.resultsTbody.appendChild(frag);
  }

  function exportCsv() {
    if (!lastGenerationResult || !lastGenerationResult.ok || lastGenerationResult.candidates.length === 0) {
      showToast('当前没有可导出的卡号结果', 'generator');
      return;
    }

    const onlyCompliant = els.showOnlyCompliant.checked;
    const rows = onlyCompliant
      ? lastGenerationResult.candidates.filter((c) => c.passedRules)
      : lastGenerationResult.candidates;

    if (rows.length === 0) {
      showToast('当前筛选下没有可导出的卡号', 'generator');
      return;
    }

    const header = ['序号', '完整卡号', '格式化卡号', '地区位', '系统派发位', '自选尾号', '校验位', '规则状态', '说明'];
    const lines = [header.join(',')];

    rows.forEach((item, idx) => {
      const status = item.passedRules ? '合规推荐' : '规则拦截';
      const note = item.violations.map((v) => v.message).join('；').replace(/"/g, '""');
      lines.push(
        [
          idx + 1,
          `"${item.cardNumber}"`,
          `"${item.formattedCard}"`,
          `"${item.segments.region}"`,
          `"${item.segments.assigned}"`,
          `"${item.segments.customTail}"`,
          item.actualCheckDigit,
          status,
          `"${note}"`,
        ].join(',')
      );
    });

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `boc-2233-${lastGenerationResult.region}-${Date.now()}.csv`;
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

    updateAll();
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

  function updateAll() {
    if (activeTab === 'advisor') {
      runAdvisor();
    } else {
      updateCardPreview();
      renderGeneratorResults();
    }
  }

  function bindEvents() {
    els.tabAdvisor.addEventListener('click', () => switchTab('advisor'));
    els.tabGenerator.addEventListener('click', () => switchTab('generator'));
    els.subTabTail6.addEventListener('click', () => switchSubTab('tail6'));
    els.subTabTail5.addEventListener('click', () => switchSubTab('tail5'));

    els.presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
    });

    els.digitButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        clearPresetHighlight();
        btn.classList.toggle('active');
        runAdvisor();
      });
    });

    els.clearDigitsBtn.addEventListener('click', () => {
      clearPresetHighlight();
      els.digitButtons.forEach((btn) => btn.classList.remove('active'));
      runAdvisor();
    });

    [
      els.patDensity,
      els.patIdentical,
      els.patIdenticalLen,
      els.patMotif,
      els.patMotifType,
      els.patSequential,
      els.patPalindrome,
      els.patSubstring,
    ].forEach((el) => {
      el.addEventListener('change', () => {
        clearPresetHighlight();
        runAdvisor();
      });
    });

    els.patSubstringInput.addEventListener('input', () => {
      clearPresetHighlight();
      els.patSubstringInput.value = Rules.sanitizeDigits(els.patSubstringInput.value).slice(0, 6);
      if (els.patSubstringInput.value.length > 0) {
        els.patSubstring.checked = true;
      }
      runAdvisor();
    });

    els.runAdvisorBtn.addEventListener('click', runAdvisor);

    els.advisorRegionInput.addEventListener('input', () => {
      syncRegion(els.advisorRegionInput.value);
      updateAll();
    });

    els.advisorRegionPreset.addEventListener('change', () => {
      if (els.advisorRegionPreset.value) {
        syncRegion(els.advisorRegionPreset.value);
        updateAll();
      }
    });

    els.regionInput.addEventListener('input', () => {
      syncRegion(els.regionInput.value);
      updateAll();
    });

    els.regionPreset.addEventListener('change', () => {
      if (els.regionPreset.value) {
        syncRegion(els.regionPreset.value);
        updateAll();
      }
    });

    els.exampleButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        els.tailInput.value = btn.dataset.example || '';
        updateAll();
      });
    });

    els.tailInput.addEventListener('input', () => {
      updateAll();
    });

    els.clearTailBtn.addEventListener('click', () => {
      els.tailInput.value = '';
      els.tailInput.focus();
      updateAll();
    });

    [
      els.ruleIdentical,
      els.ruleSequentialSelect,
      els.ruleScopeSelect,
      els.ruleForbid4,
      els.showOnlyCompliant,
    ].forEach((control) => {
      control.addEventListener('change', updateAll);
    });

    els.copyCompliantBtn.addEventListener('click', () => {
      if (!lastGenerationResult || !lastGenerationResult.ok) {
        showToast('请先输入有效的地区位与尾号', 'generator');
        return;
      }
      const list = lastGenerationResult.candidates
        .filter((c) => c.passedRules)
        .map((c) => c.cardNumber);
      if (list.length === 0) {
        showToast('当前没有完全合规的卡号可复制', 'generator');
        return;
      }
      copyText(list.join('\n'), `全部 ${list.length} 个合规卡号`);
    });

    els.exportCsvBtn.addEventListener('click', exportCsv);
  }

  initRegionPresets();
  bindEvents();
  switchTab('advisor');
})();
