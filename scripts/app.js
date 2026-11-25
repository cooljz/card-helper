(function () {
  'use strict';

  const Rules = window.BocCardRules;
  if (!Rules) {
    throw new Error('BocCardRules module failed to load.');
  }

  const els = {
    tabGenerator: document.getElementById('tabGenerator'),
    tabValidator: document.getElementById('tabValidator'),
    generatorSection: document.getElementById('generatorSection'),
    validatorSection: document.getElementById('validatorSection'),

    previewRegion: document.getElementById('previewRegion'),
    previewAssigned: document.getElementById('previewAssigned'),
    previewTail: document.getElementById('previewTail'),

    regionInput: document.getElementById('regionInput'),
    regionPreset: document.getElementById('regionPreset'),
    tailModeRadios: document.querySelectorAll('input[name="tailMode"]'),
    tailInputLabel: document.getElementById('tailInputLabel'),
    tailInput: document.getElementById('tailInput'),
    tailInputHint: document.getElementById('tailInputHint'),
    clearTailBtn: document.getElementById('clearTailBtn'),
    inputTailStatus: document.getElementById('inputTailStatus'),
    quickExamples: document.querySelector('.quick-examples'),

    fullCardInput: document.getElementById('fullCardInput'),
    clearFullCardBtn: document.getElementById('clearFullCardBtn'),
    validatorOutput: document.getElementById('validatorOutput'),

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

  let activeTab = 'generator';
  let lastGenerationResult = null;
  let toastTimer = null;

  const MODE_META = {
    tail6: {
      length: 6,
      label: '自选尾号（6 位，第 11–16 位，支持 ? 通配符）',
      placeholder: '输入 6 位数字或含 ?',
      hint: '输入第 11–16 位（末位为 Luhn 校验位）。系统将穷举第 9–10 位（00–99），支持最多 2 个 ?/* 通配符。',
      examples: [
        { label: '示例 520314', value: '520314' },
        { label: '示例 131420', value: '131420' },
        { label: '通配 2233?8', value: '2233?8' },
      ],
    },
    tail5_last: {
      length: 5,
      label: '自选后 5 位（第 12–16 位，含校验位，支持 ? 通配符）',
      placeholder: '输入 5 位数字或含 ?',
      hint: '输入第 12–16 位，第 9–11 位由系统派发（000–999）。支持最多 1 个 ?/* 通配符。',
      examples: [
        { label: '示例 52023', value: '52023' },
        { label: '示例 33221', value: '33221' },
        { label: '通配 520?8', value: '520?8' },
      ],
    },
    tail5_prefix: {
      length: 5,
      label: '自选第 11–15 位（5 位，自动算出第 16 位校验位）',
      placeholder: '输入 5 位数字或含 ?',
      hint: '输入第 11–15 位，系统将枚举第 9–10 位（00–99）并自动计算唯一成立的第 16 位 Luhn 校验位。',
      examples: [
        { label: '示例 52013', value: '52013' },
        { label: '示例 22338', value: '22338' },
        { label: '通配 1314?', value: '1314?' },
      ],
    },
  };

  function getSelectedMode() {
    for (const radio of els.tailModeRadios) {
      if (radio.checked) return radio.value;
    }
    return 'tail6';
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
    Rules.REGION_PRESETS.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.code;
      opt.textContent = item.label;
      els.regionPreset.appendChild(opt);
    });
    els.regionPreset.value = els.regionInput.value;
  }

  function showToast(message) {
    els.resultsFeedback.textContent = message;
    els.resultsFeedback.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.resultsFeedback.hidden = true;
    }, 2600);
  }

  function renderQuickExamples(mode) {
    const meta = MODE_META[mode];
    els.quickExamples.innerHTML = '';
    meta.examples.forEach((ex) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = ex.label;
      btn.addEventListener('click', () => {
        els.tailInput.value = ex.value;
        updateAll();
      });
      els.quickExamples.appendChild(btn);
    });
  }

  function updateModeMeta() {
    const mode = getSelectedMode();
    const meta = MODE_META[mode];
    els.tailInputLabel.textContent = meta.label;
    els.tailInput.maxLength = meta.length;
    els.tailInput.placeholder = meta.placeholder;
    els.tailInputHint.textContent = meta.hint;

    const current = Rules.sanitizeDigits(els.tailInput.value);
    if (current.length > meta.length) {
      els.tailInput.value = current.slice(0, meta.length);
    }
    renderQuickExamples(mode);
  }

  function updateCardPreview() {
    if (activeTab === 'validator') {
      const clean = Rules.sanitizeDigits(els.fullCardInput.value);
      const padded = (clean + '________________').slice(0, 16);
      els.previewRegion.textContent = padded.slice(6, 8);
      els.previewAssigned.textContent = padded.slice(8, 10);
      els.previewTail.textContent = padded.slice(10, 16);
      return;
    }

    const mode = getSelectedMode();
    const region = (Rules.sanitizeDigits(els.regionInput.value) + '__').slice(0, 2);
    const tailRaw = Rules.sanitizeDigits(els.tailInput.value).replace(/\*/g, '?');
    els.previewRegion.textContent = region;
    els.previewAssigned.textContent = '??';

    if (mode === 'tail6') {
      els.previewTail.textContent = (tailRaw + '______').slice(0, 6);
    } else if (mode === 'tail5_last') {
      els.previewTail.textContent = '?' + (tailRaw + '_____').slice(0, 5);
    } else {
      els.previewTail.textContent = (tailRaw + '_____').slice(0, 5) + '✓';
    }
  }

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

  function createSegmentNode(text, className) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  }

  function buildSegmentedCardCell(candidate) {
    const wrapper = document.createElement('div');
    wrapper.className = 'card-mono';
    const { bin, region, assigned, customTail } = candidate.segments;
    wrapper.appendChild(createSegmentNode(bin, 'c-bin'));
    wrapper.appendChild(document.createTextNode(' '));
    wrapper.appendChild(createSegmentNode(region, 'c-region'));
    wrapper.appendChild(createSegmentNode(assigned, 'c-assigned'));
    wrapper.appendChild(document.createTextNode(' '));
    wrapper.appendChild(createSegmentNode(customTail, 'c-tail'));
    return wrapper;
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

  function renderGeneratorResults() {
    const mode = getSelectedMode();
    const region = els.regionInput.value;
    const tail = els.tailInput.value;
    const rules = getRuleOptions();

    const res = Rules.generateCandidates({ mode, region, tail, rules });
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
      tdCard.appendChild(buildSegmentedCardCell(item));

      const tdAssigned = document.createElement('td');
      tdAssigned.className = 'card-mono';
      tdAssigned.textContent = item.segments.assigned;

      const tdCheck = document.createElement('td');
      tdCheck.className = 'card-mono';
      tdCheck.textContent = `${item.actualCheckDigit} ✓`;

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

      tr.append(tdIdx, tdCard, tdAssigned, tdCheck, tdStatus, tdAction);
      frag.appendChild(tr);
    });

    els.resultsTbody.appendChild(frag);
  }

  function createValCard(kind, title, lines) {
    const box = document.createElement('div');
    box.className = `val-card ${kind}`;
    const h4 = document.createElement('h4');
    h4.textContent = title;
    box.appendChild(h4);

    if (lines.length === 1) {
      const p = document.createElement('div');
      p.textContent = lines[0];
      box.appendChild(p);
    } else if (lines.length > 1) {
      const ul = document.createElement('ul');
      lines.forEach((line) => {
        const li = document.createElement('li');
        li.textContent = line;
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    return box;
  }

  function renderValidatorOutput() {
    const raw = els.fullCardInput.value;
    const clean = Rules.sanitizeDigits(raw);
    const out = els.validatorOutput;
    out.innerHTML = '';

    if (!clean) {
      out.appendChild(
        createValCard('', '等待输入', ['请输入 16 位完整卡号，系统将即时校验 Luhn 校验位与中行规则。'])
      );
      return;
    }

    const evalRes = Rules.evaluateCard(clean, {
      customStartIndex: 10,
      rules: getRuleOptions(),
    });

    if (!evalRes.validFormat) {
      out.appendChild(
        createValCard('bad', '格式未完成或错误', [
          `卡号需为 16 位纯数字（当前已输入 ${clean.length} 位）。`,
        ])
      );
      return;
    }

    // Card 1: BIN & Structure
    out.appendChild(
      createValCard(
        evalRes.validBin ? 'ok' : 'bad',
        evalRes.validBin ? 'BIN 前缀匹配：223300（中行 2233 万事达借记卡）' : 'BIN 前缀不是 223300',
        [
          `地区位（第 7–8 位）：${evalRes.segments.region} ｜ 系统派发位（第 9–10 位）：${evalRes.segments.assigned} ｜ 尾号（第 11–16 位）：${evalRes.segments.customTail}`,
        ]
      )
    );

    // Card 2: Luhn Check Digit
    if (evalRes.validLuhn) {
      out.appendChild(
        createValCard('ok', 'Luhn 校验位成立 ✓', [
          `第 16 位校验码为 ${evalRes.actualCheckDigit}，符合国际银行卡 MOD 10 算法，数学上是一个合法卡号。`,
        ])
      );
    } else {
      const fixedCard = evalRes.cardNumber.slice(0, 15) + evalRes.expectedCheckDigit;
      const badCard = createValCard('bad', 'Luhn 校验位不成立 ✗', [
        `您输入的末位是 ${evalRes.actualCheckDigit}，但根据前 15 位计算，正确的第 16 位校验位必须是 ${evalRes.expectedCheckDigit}。`,
        `修正后的合法卡号：${Rules.formatCardNumber(fixedCard)}`,
      ]);
      const fixBtn = document.createElement('button');
      fixBtn.type = 'button';
      fixBtn.className = 'btn-secondary btn-fix-card';
      fixBtn.textContent = '替换为修正后的合法卡号';
      fixBtn.addEventListener('click', () => {
        els.fullCardInput.value = Rules.formatCardNumber(fixedCard);
        updateAll();
      });
      badCard.appendChild(fixBtn);
      out.appendChild(badCard);
    }

    // Card 3: BOC Custom Rules
    if (evalRes.passedRules) {
      out.appendChild(
        createValCard('ok', '附加选号规则通过 ✓', [
          '未检测到连续 3 位及以上相同数字或不允许的顺子组合（仍需以中行实际号池未被占用为准）。',
        ])
      );
    } else {
      out.appendChild(
        createValCard(
          'bad',
          '触发中行自定义选号拦截规则 ✗',
          evalRes.violations.map((v) => v.message)
        )
      );
    }
  }

  function switchTab(tab) {
    activeTab = tab;
    const isGen = tab === 'generator';
    els.tabGenerator.classList.toggle('active', isGen);
    els.tabValidator.classList.toggle('active', !isGen);
    els.tabGenerator.setAttribute('aria-selected', String(isGen));
    els.tabValidator.setAttribute('aria-selected', String(!isGen));
    els.generatorSection.hidden = !isGen;
    els.validatorSection.hidden = isGen;
    updateAll();
  }

  function updateAll() {
    updateCardPreview();
    if (activeTab === 'generator') {
      renderGeneratorResults();
    } else {
      renderValidatorOutput();
    }
  }

  function exportCsv() {
    if (!lastGenerationResult || !lastGenerationResult.ok || lastGenerationResult.candidates.length === 0) {
      showToast('当前没有可导出的卡号结果');
      return;
    }

    const onlyCompliant = els.showOnlyCompliant.checked;
    const rows = onlyCompliant
      ? lastGenerationResult.candidates.filter((c) => c.passedRules)
      : lastGenerationResult.candidates;

    if (rows.length === 0) {
      showToast('当前筛选下没有可导出的卡号');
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
    showToast(`已导出 ${rows.length} 条记录到 CSV`);
  }

  function bindEvents() {
    els.tabGenerator.addEventListener('click', () => switchTab('generator'));
    els.tabValidator.addEventListener('click', () => switchTab('validator'));

    els.regionInput.addEventListener('input', () => {
      const clean = Rules.sanitizeDigits(els.regionInput.value).slice(0, 2);
      els.regionInput.value = clean;
      const matched = Rules.REGION_PRESETS.some((p) => p.code === clean);
      els.regionPreset.value = matched ? clean : '';
      updateAll();
    });

    els.regionPreset.addEventListener('change', () => {
      if (els.regionPreset.value) {
        els.regionInput.value = els.regionPreset.value;
        updateAll();
      }
    });

    els.tailModeRadios.forEach((radio) => {
      radio.addEventListener('change', () => {
        updateModeMeta();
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

    els.fullCardInput.addEventListener('input', () => {
      updateAll();
    });

    els.clearFullCardBtn.addEventListener('click', () => {
      els.fullCardInput.value = '';
      els.fullCardInput.focus();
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
        showToast('请先输入有效的地区位与尾号');
        return;
      }
      const list = lastGenerationResult.candidates
        .filter((c) => c.passedRules)
        .map((c) => c.cardNumber);
      if (list.length === 0) {
        showToast('当前没有完全合规的卡号可复制');
        return;
      }
      copyText(list.join('\n'), `全部 ${list.length} 个合规卡号`);
    });

    els.exportCsvBtn.addEventListener('click', exportCsv);
  }

  initRegionPresets();
  updateModeMeta();
  bindEvents();
  updateAll();
})();
