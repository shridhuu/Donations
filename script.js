/* ==========================================================
   SHRIDHUU SITE - UNIFIED JAVASCRIPT CONTROLLER
   Theme, clipboard, accessible QR panels, live schedule,
   single-source donation sync (goals + Hall of Fame + ledger),
   and on-demand SheetJS XLSX export
   ========================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const MONTH_NAMES = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ];

  async function fetchData(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url, { cache: 'no-cache', signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function refreshIcons() {
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  refreshIcons();

  // --- 1. Theme Management (Dark / Light / System) ---
  const themeToggleBtn = document.getElementById('theme-toggle');
  const themeLabel = document.getElementById('theme-label');
  const htmlEl = document.documentElement;
  let currentTheme = 'dark';
  try {
    const saved = localStorage.getItem('fansub_theme');
    if (['dark', 'light', 'system'].includes(saved)) currentTheme = saved;
  } catch {
    // Storage is optional. Keep the preference for this page only.
  }

  function applyTheme(theme) {
    let effectiveTheme = theme;
    if (theme === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      effectiveTheme = prefersDark ? 'dark' : 'light';
    }

    htmlEl.setAttribute('data-theme', effectiveTheme);
    try {
      localStorage.setItem('fansub_theme', theme);
    } catch {
      // Some browsers allow reads but disallow writes.
    }

    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', effectiveTheme === 'light' ? '#f8fafc' : '#0a0b0e');
    }

    if (themeToggleBtn && themeLabel) {
      const iconName = theme === 'dark' ? 'moon' : (theme === 'light' ? 'sun' : 'monitor');
      const labelText = theme === 'dark' ? 'Dark' : (theme === 'light' ? 'Light' : 'System');
      themeLabel.textContent = labelText;
      const next = { dark: 'light', light: 'system', system: 'dark' }[theme];
      themeToggleBtn.setAttribute('aria-label', `${labelText} theme. Switch to ${next}`);

      const existingIcon = themeToggleBtn.querySelector('#theme-icon, svg');
      if (existingIcon) {
        const freshIcon = document.createElement('i');
        freshIcon.id = 'theme-icon';
        freshIcon.setAttribute('data-lucide', iconName);
        freshIcon.setAttribute('aria-hidden', 'true');
        existingIcon.replaceWith(freshIcon);
      }
      refreshIcons();
    }
  }

  applyTheme(currentTheme);

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      currentTheme = currentTheme === 'dark' ? 'light' : (currentTheme === 'light' ? 'system' : 'dark');
      applyTheme(currentTheme);
    });
  }

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (currentTheme === 'system') {
      applyTheme('system');
    }
  });

  // --- 2. Accessible Toast & Clipboard Functionality ---
  const toast = document.getElementById('toast');
  let toastTimeout;

  function showToast(message, isError = false) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle('error', isError);
    toast.classList.add('visible');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toast.classList.remove('visible');
    }, 2200);
  }

  function fallbackCopy(text, trigger) {
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(field);
    try {
      field.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
      trigger.focus({ preventScroll: true });
    }
  }

  async function copyAddress(trigger) {
    const row = trigger.closest('.donate-row');
    const button = row.querySelector('.btn-copy');
    const text = trigger.dataset.copy;
    if (!text || row.hasAttribute('aria-busy')) return;
    row.setAttribute('aria-busy', 'true');
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = fallbackCopy(text, trigger);
    }
    row.removeAttribute('aria-busy');
    row.parentElement.querySelector('.manual-copy')?.remove();
    clearTimeout(button.resetTimer);
    button.classList.toggle('copied', copied);
    if (copied) {
      showToast('Copied to clipboard');
      button.resetTimer = setTimeout(() => button.classList.remove('copied'), 1800);
      return;
    }

    const label = document.createElement('label');
    label.className = 'manual-copy';
    label.textContent = 'Copy failed. Select and copy this value manually.';
    const field = document.createElement('textarea');
    field.readOnly = true;
    field.value = text;
    field.rows = 2;
    field.addEventListener('focus', () => field.select());
    label.appendChild(field);
    row.after(label);
    showToast('Copy failed. Use the full value below.', true);
    trigger.focus({ preventScroll: true });
  }

  document.querySelectorAll('[data-copy]').forEach(el => {
    el.addEventListener('click', () => copyAddress(el));
  });

  // --- 3. Accessible Inline QR Panels (Escape + Outside-Click Close) ---
  function closeAllQrPanels() {
    document.querySelectorAll('.donate-row-wrapper').forEach(wrapper => {
      wrapper.classList.remove('qr-active');
      const panel = wrapper.querySelector('.qr-inline-panel');
      const qrBtn = wrapper.querySelector('.btn-qr');
      if (panel) panel.hidden = true;
      if (qrBtn) {
        qrBtn.classList.remove('active');
        qrBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  document.querySelectorAll('.btn-qr').forEach(button => {
    button.addEventListener('click', e => {
      e.stopPropagation();
      const wrapper = button.closest('.donate-row-wrapper');
      if (!wrapper) return;

      const panel = wrapper.querySelector('.qr-inline-panel');
      const qrTarget = wrapper.querySelector('.qr-code-target');
      const address = button.getAttribute('data-qr-address');
      const isAlreadyOpen = panel && !panel.hidden;

      closeAllQrPanels();

      if (!isAlreadyOpen && panel && qrTarget && address) {
        qrTarget.innerHTML = '';
        if (window.QRCode) {
          new window.QRCode(qrTarget, {
            text: address,
            width: 170,
            height: 170,
            colorDark: '#000000',
            colorLight: '#ffffff',
            correctLevel: window.QRCode.CorrectLevel.H
          });
        } else {
          qrTarget.innerHTML = '<p style="color:#be123c; font-size:0.75rem;">QR generator offline</p>';
        }

        panel.hidden = false;
        wrapper.classList.add('qr-active');
        button.classList.add('active');
        button.setAttribute('aria-expanded', 'true');
      }
    });
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.donate-row-wrapper.qr-active')) {
      closeAllQrPanels();
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const openBtn = document.querySelector('.donate-row-wrapper.qr-active .btn-qr');
      if (openBtn) {
        closeAllQrPanels();
        openBtn.focus();
      }
    }
  });

  // --- 4. Goal Progress Bar Renderer ---
  function updateProgressCard(card, currentVal, targetVal) {
    if (!card) return;
    card.setAttribute('data-current', String(currentVal));
    card.setAttribute('data-target', String(targetVal));

    const rawPercentage = targetVal > 0 ? (currentVal / targetVal) * 100 : 0;
    const barWidth = Math.min(100, Math.max(0, rawPercentage));

    const progressAmountEl = card.querySelector('.progress-amount');
    const progressPercentEl = card.querySelector('.progress-percent');
    const progressTrackEl = card.querySelector('.progress-track');
    const progressFillEl = card.querySelector('.progress-fill');

    if (progressAmountEl) {
      const currentFormatted = Number(currentVal).toLocaleString('en-US', { maximumFractionDigits: 2 });
      const targetFormatted = Number(targetVal).toLocaleString('en-US', { maximumFractionDigits: 0 });
      progressAmountEl.textContent = `$${currentFormatted} / $${targetFormatted}`;
    }

    if (progressTrackEl) {
      progressTrackEl.setAttribute('aria-valuenow', String(Math.min(currentVal, targetVal)));
      progressTrackEl.setAttribute('aria-valuemax', String(targetVal));
      progressTrackEl.setAttribute('aria-valuetext', progressAmountEl.textContent);
    }

    if (rawPercentage >= 100) {
      card.classList.add('goal-funded');
      if (progressPercentEl) {
        progressPercentEl.innerHTML = `${Math.round(rawPercentage)}% &bull; Funded`;
      }
    } else {
      card.classList.remove('goal-funded');
      if (progressPercentEl) {
        progressPercentEl.textContent = `${Math.round(rawPercentage)}%`;
      }
    }

    if (progressFillEl) {
      progressFillEl.style.width = `${barWidth}%`;
    }
  }

  // --- 5. Shared Transactions Normalization & Single-Source Hydration ---
  function formatCurrency(val) {
    return Number(val || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function extractDonorName(tx) {
    if (tx.donor !== undefined) return tx.donor;
    const match = String(tx.note || '').match(/^Donation from\s+(.+)$/i);
    return match ? match[1].trim() : null;
  }

  function normalizeTransactions(rawData) {
    const rate = rawData.exchangeRate;
    const list = rawData.transactions;
    if (!Array.isArray(list) || !Number.isFinite(rate) || rate <= 0 ||
        ![rawData.monthlyTarget, rawData.pcTarget].every(n => Number.isFinite(n) && n > 0)) {
      throw new Error('Invalid ledger');
    }

    return list
      .map(tx => {
        const dateStr = tx.date;
        const usdVal = tx.usd;
        const inrVal = tx.inr ?? usdVal * rate;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) ||
            new Date(dateStr).toISOString().slice(0, 10) !== dateStr ||
            !['+', '-'].includes(tx.type) || !Number.isFinite(usdVal) || usdVal < 0 ||
            !Number.isFinite(inrVal) || inrVal < 0) {
          throw new Error('Invalid transaction');
        }
        const [year, monthPart, day] = dateStr.split('-');
        const monthIdx = Number(monthPart) - 1;
        const dayNum = Number(day);

        return {
          date: dateStr,
          year,
          yearMonth: `${year}-${monthPart}`,
          monthIdx,
          monthName: MONTH_NAMES[monthIdx],
          dayNum,
          dayDisplay: tx.dayDisplay ? String(tx.dayDisplay) : null,
          type: tx.type,
          usd: usdVal,
          inr: inrVal,
          account: tx.account || 'Crypto',
          proxied: Boolean(tx.proxied),
          donor: extractDonorName(tx),
          note: tx.note || ''
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  function buildDonorCardHtml(donor, index, monthDisplay) {
    const isTop = index === 0;
    const avatarRankClass = index === 0 ? 'avatar-gold' : (index === 1 ? 'avatar-silver' : (index === 2 ? 'avatar-bronze' : ''));
    const rankTagClass = index === 0 ? 'rank-gold' : (index === 1 ? 'rank-silver' : 'rank-bronze');
    const rankLabel = index === 0 ? '#1 Top Supporter' : `#${index + 1} Supporter`;
    const initial = escapeHtml(Array.from(donor.name.trim())[0] || '?').toUpperCase();
    const amountFormatted = Number.isInteger(donor.usd) ? donor.usd.toString() : donor.usd.toFixed(2);
    const badgeHtml = isTop
      ? '<span class="donator-badge badge-top"><i data-lucide="crown" aria-hidden="true"></i> Top Donator</span>'
      : '<span class="donator-badge badge-donator"><i data-lucide="heart" aria-hidden="true"></i> Donator</span>';
    const crownHtml = isTop
      ? '<span class="avatar-crown"><i data-lucide="crown" aria-hidden="true"></i></span>'
      : '';

    return `
      <div class="donator-card ${isTop ? 'top-backer' : ''}">
        <div class="donator-card-header">
          <div class="donator-avatar ${avatarRankClass}">
            <span>${initial}</span>
            ${crownHtml}
          </div>
          <div class="donator-meta">
            <span class="donator-name">${escapeHtml(donor.name)}</span>
            ${badgeHtml}
          </div>
          <span class="donator-amount">$${amountFormatted}</span>
        </div>
        <div class="donator-footer">
          <span class="donator-rank-tag ${rankTagClass}">${rankLabel}</span>
          <span class="donator-date">${escapeHtml(monthDisplay)}</span>
        </div>
      </div>
    `;
  }

  function hydrateDonatePageFromLedger(rawData, txs) {
    const monthlyCard = document.getElementById('progressCard');
    const pcCard = document.getElementById('pcProgressCard');
    const currentGrid = document.getElementById('currentDonatorsGrid');
    const archiveContainer = document.getElementById('archiveDonatorsContainer');

    if (!monthlyCard && !pcCard && !currentGrid) return;

    const now = new Date();
    const currentYearMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const currentMonthTitle = MONTH_NAMES[now.getUTCMonth()];
    const currentMonthCapitalized = currentMonthTitle.charAt(0).toUpperCase() + currentMonthTitle.slice(1);

    let monthlyInUsd = 0;
    let totalInUsd = 0;
    const hasPcBase = rawData.pcBase !== undefined && rawData.pcBase !== null;
    const pcBase = hasPcBase ? parseFloat(rawData.pcBase) : 0;
    const pcBaseSince = rawData.pcBaseSince ? String(rawData.pcBaseSince) : '';
    let pcDonationsIn = 0;

    // Group named donor contributions by YYYY-MM
    const monthlyDonorsMap = new Map();

    txs.forEach(tx => {
      if (tx.type !== '+') return;
      totalInUsd += tx.usd;
      if (tx.yearMonth === currentYearMonth) {
        monthlyInUsd += tx.usd;
      }
      if (hasPcBase && (!pcBaseSince || tx.date >= pcBaseSince)) {
        pcDonationsIn += tx.usd;
      }

      if (tx.donor) {
        if (!monthlyDonorsMap.has(tx.yearMonth)) {
          monthlyDonorsMap.set(tx.yearMonth, new Map());
        }
        const monthGroup = monthlyDonorsMap.get(tx.yearMonth);
        monthGroup.set(tx.donor, (monthGroup.get(tx.donor) || 0) + tx.usd);
      }
    });

    const monthlyTarget = rawData.monthlyTarget;
    const pcTarget = rawData.pcTarget;
    const pcCurrentVal = hasPcBase ? (pcBase + pcDonationsIn) : totalInUsd;

    const monthlyLabelEl = document.getElementById('monthlyGoalLabel');
    if (monthlyLabelEl) {
      monthlyLabelEl.textContent = `${currentMonthCapitalized} Goal`;
    }

    updateProgressCard(monthlyCard, monthlyInUsd, monthlyTarget);
    updateProgressCard(pcCard, pcCurrentVal, pcTarget);

    if (currentGrid && archiveContainer) {
      const sortedMonths = Array.from(monthlyDonorsMap.keys()).sort((a, b) => b.localeCompare(a));
      const activeDonorsMap = monthlyDonorsMap.get(currentYearMonth) || new Map();
      const activeDonors = Array.from(activeDonorsMap.entries())
        .map(([name, usd]) => ({ name, usd }))
        .sort((a, b) => b.usd - a.usd);

      const currentMonthLabel = `${currentMonthCapitalized} ${now.getUTCFullYear()}`;
      const cardsHtml = activeDonors
        .map((d, idx) => buildDonorCardHtml(d, idx, currentMonthLabel))
        .join('');

      const joinCardHtml = `
        <div class="donator-card join-showcase-card">
          <div class="join-icon-box">
            <i data-lucide="user-plus" aria-hidden="true"></i>
          </div>
          <div class="join-content">
            <span class="join-title">${activeDonors.length === 0 ? `Be First in ${currentMonthCapitalized}` : 'Join The Showcase'}</span>
            <p class="join-desc">
              Include your Discord handle with your donation or DM @shridhuu to get featured here.
            </p>
          </div>
        </div>
      `;

      currentGrid.innerHTML = cardsHtml + joinCardHtml;

      // Render previous months archive
      const archiveMonths = sortedMonths.filter(ym => ym !== currentYearMonth);
      archiveContainer.innerHTML = archiveMonths.map(ym => {
        const [yr, mo] = ym.split('-');
        const mName = MONTH_NAMES[Math.max(0, Math.min(11, parseInt(mo, 10) - 1))];
        const mCap = mName.charAt(0).toUpperCase() + mName.slice(1);
        const donorsList = Array.from(monthlyDonorsMap.get(ym).entries())
          .map(([name, usd]) => ({ name, usd }))
          .sort((a, b) => b.usd - a.usd);

        return `
          <div class="donators-archive">
            <h3 class="section-title archive-heading">${mCap} Donators</h3>
            <div class="donators-grid">
              ${donorsList.map((d, idx) => buildDonorCardHtml(d, idx, `${mCap} ${yr}`)).join('')}
            </div>
          </div>
        `;
      }).join('');

      refreshIcons();
    }
  }

  // --- 6. Transparency Page Controller & Lazy SheetJS Loader ---
  const transactionsContainer = document.getElementById('transactionsContainer');
  let allNormalizedTransactions = [];
  let sheetJsPromise = null;

  function loadSheetJs() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (sheetJsPromise) return sheetJsPromise;

    sheetJsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      script.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error('XLSX missing')));
      script.onerror = () => {
        sheetJsPromise = null;
        reject(new Error('Failed to load XLSX bundle'));
      };
      document.head.appendChild(script);
    });
    return sheetJsPromise;
  }

  function renderTransparencyPage(rawData, transactions) {
    if (!transactionsContainer) return;
    allNormalizedTransactions = transactions;

    let totalInUsd = 0;
    let totalOutUsd = 0;
    let totalUsd = 0;
    let totalInr = 0;

    allNormalizedTransactions.forEach(tx => {
      if (tx.type === '+') {
        totalInUsd += tx.usd;
        totalUsd += tx.usd;
        totalInr += tx.inr;
      } else {
        totalOutUsd += tx.usd;
        totalUsd -= tx.usd;
        totalInr -= tx.inr;
      }
    });

    if (rawData.currentBalanceUSD !== undefined) totalUsd = parseFloat(rawData.currentBalanceUSD);
    if (rawData.currentBalanceINR !== undefined) totalInr = parseFloat(rawData.currentBalanceINR);

    const balanceInrEl = document.getElementById('balanceInr');
    const balanceUsdEl = document.getElementById('balanceUsd');
    const totalInUsdEl = document.getElementById('totalInUsd');
    const totalOutUsdEl = document.getElementById('totalOutUsd');
    const balanceRateNoteEl = document.getElementById('balanceRateNote');

    if (balanceInrEl) balanceInrEl.textContent = `\u20B9${formatCurrency(totalInr)}`;
    if (balanceUsdEl) balanceUsdEl.textContent = `$${formatCurrency(totalUsd)}`;
    if (totalInUsdEl) totalInUsdEl.textContent = `+$${formatCurrency(totalInUsd)}`;
    if (totalOutUsdEl) totalOutUsdEl.textContent = `-$${formatCurrency(totalOutUsd)}`;
    if (balanceRateNoteEl && rawData.exchangeRate) {
      balanceRateNoteEl.textContent = `1 USD \u2248 \u20B9${Number(rawData.exchangeRate).toFixed(2)}`;
    }

    const yearsMap = new Map();
    allNormalizedTransactions.forEach(tx => {
      if (!yearsMap.has(tx.year)) {
        yearsMap.set(tx.year, new Map());
      }
      const monthsMap = yearsMap.get(tx.year);
      if (!monthsMap.has(tx.monthName)) {
        monthsMap.set(tx.monthName, []);
      }
      monthsMap.get(tx.monthName).push(tx);
    });

    transactionsContainer.textContent = transactions.length ? '' : 'No transactions recorded yet.';

    yearsMap.forEach((monthsMap, year) => {
      const yearBlock = document.createElement('div');
      yearBlock.className = 'ledger-year-card';

      let tbodyHtml = '';
      monthsMap.forEach((txList, monthName) => {
        const monthLabel = monthName.charAt(0).toUpperCase() + monthName.slice(1);
        tbodyHtml += `
          <tr class="tx-month-row">
            <td colspan="6">
              <span class="month-row-label"><span class="month-chevron">&gt;</span> ${escapeHtml(monthLabel)} ${escapeHtml(year)}</span>
            </td>
          </tr>
        `;

        txList.forEach(tx => {
          const isOut = tx.type === '-';
          const rowClass = isOut ? 'tx-negative' : 'tx-positive';
          const signPrefix = isOut ? '-' : '+';
          const typeBadge = isOut
            ? '<span class="spec-price">Expense</span>'
            : '<span class="spec-badge-bought">Donation</span>';
          const dayPadded = escapeHtml(tx.dayDisplay || String(tx.dayNum).padStart(2, '0'));

          tbodyHtml += `
            <tr class="tx-row ${rowClass}">
              <td class="col-date" data-month="${monthLabel.slice(0, 3)}">${dayPadded}</td>
              <td class="col-type">${typeBadge}</td>
              <td class="col-usd">${signPrefix}$${formatCurrency(tx.usd)}</td>
              <td class="col-inr">${signPrefix}\u20B9${formatCurrency(tx.inr)}</td>
              <td class="col-account">
                <span class="tag-pill">${escapeHtml(tx.account)}</span>
              </td>
              <td class="col-note">${escapeHtml(tx.note)}</td>
            </tr>
          `;
        });
      });

      const entryCount = allNormalizedTransactions.filter(t => t.year === year).length;
      yearBlock.innerHTML = `
        <div class="ledger-year-header">
          <div class="ledger-year-title">
            <i data-lucide="calendar" aria-hidden="true"></i>
            <span>${escapeHtml(year)} Ledger</span>
            <span class="spec-badge current-badge">${entryCount} ${entryCount === 1 ? 'Entry' : 'Entries'}</span>
          </div>
          <div class="export-actions-group">
            <button type="button" class="btn-action export-btn" data-export-year="${escapeHtml(year)}" data-export-format="csv" aria-label="${escapeHtml(year)} CSV download">
              <i data-lucide="download" aria-hidden="true"></i>
              <span>${escapeHtml(year)} CSV</span>
            </button>
            <button type="button" class="btn-action export-btn" data-export-year="${escapeHtml(year)}" data-export-format="xlsx" aria-label="${escapeHtml(year)} XLSX download">
              <i data-lucide="file-spreadsheet" aria-hidden="true"></i>
              <span>${escapeHtml(year)} XLSX</span>
            </button>
          </div>
        </div>
        <div class="tx-table-wrapper">
          <table class="tx-table">
            <thead>
              <tr>
                <th scope="col" class="col-date">Day</th>
                <th scope="col" class="col-type">Type</th>
                <th scope="col" class="col-usd">USD</th>
                <th scope="col" class="col-inr">INR</th>
                <th scope="col" class="col-account">Channel</th>
                <th scope="col" class="col-note">Description</th>
              </tr>
            </thead>
            <tbody>
              ${tbodyHtml}
            </tbody>
          </table>
        </div>
      `;

      transactionsContainer.appendChild(yearBlock);
    });

    refreshIcons();
  }

  async function exportRecords(yearFilter, format, btnEl) {
    const filtered = yearFilter === 'all'
      ? allNormalizedTransactions
      : allNormalizedTransactions.filter(tx => tx.year === String(yearFilter));

    if (!filtered.length) return;

    const filenameBase = `shridhuu-transparency-${yearFilter === 'all' ? 'all-time' : yearFilter}`;

    if (format === 'xlsx') {
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.setAttribute('aria-busy', 'true');
      }
      showToast('Preparing spreadsheet…');

      try {
        const XLSX = await loadSheetJs();
        const rows = filtered.map(tx => ({
          Date: tx.date,
          Type: tx.type,
          USD: Number(tx.usd.toFixed(2)),
          INR: Number(tx.inr.toFixed(2)),
          Account: tx.account,
          Proxied: tx.proxied ? 'Yes' : 'No',
          Note: tx.note
        }));
        const worksheet = XLSX.utils.json_to_sheet(rows);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Transactions');
        XLSX.writeFile(workbook, `${filenameBase}.xlsx`);
        showToast(`Downloaded ${filenameBase}.xlsx`);
        return;
      } catch (err) {
        console.warn('XLSX load failed, falling back to CSV:', err);
      } finally {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.removeAttribute('aria-busy');
        }
      }
    }

    const headers = ['Date', 'Type', 'USD', 'INR', 'Account', 'Proxied', 'Note'];
    const csvLines = [headers.join(',')];
    filtered.forEach(tx => {
      const escapedNote = `"${String(tx.note).replace(/"/g, '""')}"`;
      const escapedAccount = `"${String(tx.account).replace(/"/g, '""')}"`;
      csvLines.push([
        tx.date,
        tx.type,
        tx.usd.toFixed(2),
        tx.inr.toFixed(2),
        escapedAccount,
        tx.proxied ? 'Yes' : 'No',
        escapedNote
      ].join(','));
    });

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filenameBase}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(format === 'xlsx' ? 'Spreadsheet unavailable. Downloaded CSV instead.' : `Downloaded ${filenameBase}.csv`);
  }

  if (transactionsContainer) {
    document.addEventListener('click', e => {
      const exportBtn = e.target.closest('.export-btn');
      if (!exportBtn) return;
      const year = exportBtn.getAttribute('data-export-year') || 'all';
      const format = exportBtn.getAttribute('data-export-format') || 'csv';
      exportRecords(year, format, exportBtn);
    });
  }

  // The Pages build leaves a dated, read-only snapshot in the HTML.
  // Only a successfully loaded ledger can enable downloads.
  const ledgerStatus = document.getElementById('ledgerStatus');
  const retryLedger = document.getElementById('retryLedger');

  async function loadLedger() {
    retryLedger.disabled = true;
    const snapshot = ledgerStatus.dataset.snapshot;
    ledgerStatus.textContent = snapshot ? `Checking for updates · Snapshot ${snapshot}` : 'Loading funding data…';
    try {
      const data = await fetchData('data/transactions.json');
      const transactions = normalizeTransactions(data);
      hydrateDonatePageFromLedger(data, transactions);
      renderTransparencyPage(data, transactions);
      document.querySelectorAll('.export-btn').forEach(btn => {
        btn.disabled = !transactions.length;
      });
      ledgerStatus.textContent = transactions.length
        ? `Latest entry · ${transactions[0].date} UTC`
        : 'No transactions recorded yet.';
      ledgerStatus.dataset.ready = 'true';
      retryLedger.hidden = true;
    } catch {
      ledgerStatus.textContent = snapshot
        ? `Update failed. Showing snapshot from ${snapshot}.`
        : 'Could not load funding data.';
      retryLedger.disabled = false;
      retryLedger.hidden = false;
    }
  }

  if (ledgerStatus) {
    retryLedger.addEventListener('click', loadLedger);
    loadLedger();
  }

  // --- 7. Schedule Page Controller (Rollover Fix, Local Day Clarity, Accessible Tabs) ---
  const dayTabsContainer = document.getElementById('dayTabs');
  const scheduleGrid = document.getElementById('scheduleGrid');

  if (dayTabsContainer && scheduleGrid) {
    const DAY_ORDER = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'nonweekly'];
    const DAY_NAMES = {
      sunday: 0,
      monday: 1,
      tuesday: 2,
      wednesday: 3,
      thursday: 4,
      friday: 5,
      saturday: 6
    };
    const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const UTC_DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const ONE_HOUR_MS = 3600000;

    let scheduleData = [];
    let activeDay = '';
    let countdownInterval = null;

    let currentUtcDayKey = UTC_DAY_KEYS[new Date().getUTCDay()];
    const nextRelease = document.getElementById('nextRelease');
    const scheduleStatus = document.getElementById('scheduleStatus');
    let nextChange = Infinity;

    // Populate local timezone badge
    const localTzBadge = document.getElementById('localTzBadge');
    if (localTzBadge) {
      try {
        const tzName = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
        const offsetMin = -new Date().getTimezoneOffset();
        const sign = offsetMin >= 0 ? '+' : '-';
        const absMin = Math.abs(offsetMin);
        const hrs = Math.floor(absMin / 60);
        const mins = absMin % 60;
        const utcOffset = `UTC${sign}${hrs}${mins ? ':' + String(mins).padStart(2, '0') : ''}`;
        localTzBadge.textContent = `${tzName} (${utcOffset})`;
      } catch {
        localTzBadge.textContent = 'Local Timezone';
      }
    }

    function calculateNextReleaseDate(dayKey, utcTimeStr) {
      if (dayKey === 'nonweekly' || !utcTimeStr) return null;
      const targetDayNum = DAY_NAMES[dayKey];
      if (targetDayNum === undefined) return null;

      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(utcTimeStr)) throw new Error('Invalid release time');
      const [targetHours, targetMinutes] = utcTimeStr.split(':').map(Number);
      const now = new Date();

      const target = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate(),
        targetHours,
        targetMinutes,
        0,
        0
      ));

      const currentDayNum = now.getUTCDay();
      let dayDiff = targetDayNum - currentDayNum;

      if (dayDiff < 0) {
        dayDiff += 7;
      } else if (dayDiff === 0 && (target.getTime() - now.getTime()) < -ONE_HOUR_MS) {
        dayDiff += 7;
      }

      target.setUTCDate(target.getUTCDate() + dayDiff);
      return target;
    }

    function formatLocalSlot(dayKey, utcTimeStr, includeDayAlways) {
      if (!utcTimeStr) return 'TBA';
      const nextDate = calculateNextReleaseDate(dayKey, utcTimeStr);
      if (!nextDate) return 'TBA';

      const timePart = nextDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
      const localDayIdx = nextDate.getDay();
      const utcDayIdx = DAY_NAMES[dayKey];
      const dayShifted = utcDayIdx !== undefined && localDayIdx !== utcDayIdx;

      if (includeDayAlways || dayShifted) {
        return `${SHORT_WEEKDAYS[localDayIdx]} \u00B7 ${timePart}`;
      }
      return timePart;
    }

    function formatCountdown(targetTimestamp) {
      if (!targetTimestamp) return { text: 'Non-weekly', isNow: false };
      const diffMs = targetTimestamp - Date.now();
      if (diffMs <= 0) return { text: 'Releasing now', isNow: true };

      const totalSeconds = Math.floor(diffMs / 1000);
      const days = Math.floor(totalSeconds / 86400);
      const hours = Math.floor((totalSeconds % 86400) / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;

      if (days > 0) return { text: `in ${days}d ${hours}h`, isNow: false };
      if (hours > 0) return { text: `in ${hours}h ${minutes}m`, isNow: false };
      if (minutes > 0) return { text: `in ${minutes}m ${seconds}s`, isNow: false };
      return { text: `in ${seconds}s`, isNow: false };
    }

    function updateNextRelease() {
      const slots = scheduleData
        .filter(show => show.status !== 'rest' && show.status !== 'completed')
        .map(show => ({ show, date: calculateNextReleaseDate(show.day, show.releaseTimeUTC) }))
        .filter(slot => slot.date)
        .sort((a, b) => a.date - b.date);

      nextRelease.hidden = !slots.length;
      if (!slots.length) return;
      const { date, show } = slots[0];
      const others = slots.filter(slot => +slot.date === +date).length - 1;
      const isNow = date.getTime() <= Date.now();
      nextChange = date.getTime() + (isNow ? ONE_HOUR_MS + 1 : 0);
      const label = document.createElement('strong');
      label.textContent = isNow ? 'Releasing now' : 'Up next';
      const time = document.createElement('span');
      time.textContent = formatLocalSlot(show.day, show.releaseTimeUTC, true);
      nextRelease.replaceChildren(label, ` ${show.show}${others ? ` + ${others} more` : ''} `, time);
    }

    function updateCountdowns() {
      const today = UTC_DAY_KEYS[new Date().getUTCDay()];
      if (today !== currentUtcDayKey) {
        currentUtcDayKey = today;
        const dot = dayTabsContainer.querySelector('.day-dot');
        const tab = document.getElementById(`tab-${today}`);
        if (dot && tab) tab.appendChild(dot);
        else dot?.remove();
      }
      // Recalculate local times and sort All Week again at slot boundaries.
      if (Date.now() >= nextChange) {
        renderScheduleGrid();
        return;
      }
      scheduleGrid.querySelectorAll('[data-target-timestamp]').forEach(el => {
        const { text, isNow } = formatCountdown(Number(el.dataset.targetTimestamp));
        const span = el.querySelector('.countdown-text');
        if (span.textContent !== text) span.textContent = text;
        el.classList.toggle('releasing-now', isNow);
      });
    }

    function activateTab(day, focusBtn) {
      if (activeDay === day) return;
      activeDay = day;

      dayTabsContainer.querySelectorAll('.day-tab-btn').forEach(b => {
        const isMatch = b.getAttribute('data-day') === day;
        b.classList.toggle('active', isMatch);
        b.setAttribute('aria-selected', isMatch ? 'true' : 'false');
        b.setAttribute('tabindex', isMatch ? '0' : '-1');
        if (isMatch && focusBtn) b.focus();
      });

      renderScheduleGrid();
      scheduleStatus.textContent = `${day === 'all' ? 'All week' : day} · ${scheduleGrid.querySelectorAll('article').length} entries`;
    }

    function renderDayTabs(availableDays) {
      dayTabsContainer.innerHTML = '';
      const tabsList = [...availableDays, 'all'];

      tabsList.forEach(day => {
        const isSelected = day === activeDay;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.role = 'tab';
        btn.id = `tab-${day}`;
        btn.className = `day-tab-btn ${isSelected ? 'active' : ''}`;
        btn.setAttribute('data-day', day);
        btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        btn.setAttribute('aria-controls', 'scheduleGrid');
        btn.setAttribute('tabindex', isSelected ? '0' : '-1');

        const labelText = day === 'all'
          ? 'All Week'
          : (day === 'nonweekly' ? 'Non-weekly' : day.charAt(0).toUpperCase() + day.slice(1));
        const full = document.createElement('span');
        full.className = 'day-full';
        full.textContent = labelText;
        const short = document.createElement('span');
        short.className = 'day-short';
        short.textContent = day === 'all' ? 'All week' : day === 'nonweekly' ? 'Other' : labelText.slice(0, 3);
        btn.append(full, short);
        btn.title = labelText;

        if (day === currentUtcDayKey) {
          const dot = document.createElement('span');
          dot.className = 'day-dot';
          dot.title = 'Today (UTC)';
          dot.setAttribute('aria-hidden', 'true');
          btn.appendChild(dot);
        }

        btn.addEventListener('click', () => activateTab(day, false));
        dayTabsContainer.appendChild(btn);
      });

      dayTabsContainer.addEventListener('keydown', e => {
        const buttons = Array.from(dayTabsContainer.querySelectorAll('.day-tab-btn'));
        const idx = buttons.findIndex(b => b.getAttribute('data-day') === activeDay);
        if (idx === -1) return;

        let nextIdx = null;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % buttons.length;
        if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + buttons.length) % buttons.length;
        if (e.key === 'Home') nextIdx = 0;
        if (e.key === 'End') nextIdx = buttons.length - 1;

        if (nextIdx !== null) {
          e.preventDefault();
          activateTab(buttons[nextIdx].getAttribute('data-day'), true);
        }
      });
    }

    function renderScheduleGrid() {
      if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval = null;
      }

      updateNextRelease();
      scheduleGrid.setAttribute('aria-labelledby', `tab-${activeDay}`);

      let filteredShows = activeDay === 'all'
        ? scheduleData.filter(show => show.status !== 'rest')
        : scheduleData.filter(show => (show.day || '').toLowerCase() === activeDay.toLowerCase());

      if (activeDay === 'all') {
        filteredShows = [...filteredShows].sort((a, b) => {
          const nextA = calculateNextReleaseDate(a.day, a.releaseTimeUTC);
          const nextB = calculateNextReleaseDate(b.day, b.releaseTimeUTC);
          return (nextA ? nextA.getTime() : Infinity) - (nextB ? nextB.getTime() : Infinity);
        });
      }

      if (filteredShows.length === 0) {
        scheduleGrid.innerHTML = `
          <div class="schedule-empty">
            <i data-lucide="coffee" aria-hidden="true"></i>
            <span class="schedule-empty-title">No Regular Releases Today</span>
            <p>No regular releases scheduled for this day. Catching up on school and commissioned batches.</p>
          </div>
        `;
        refreshIcons();
        return;
      }

      scheduleGrid.innerHTML = '';

      filteredShows.forEach(show => {
        const card = document.createElement('article');
        const isCompleted = show.status === 'completed';
        const isRest = show.status === 'rest';
        card.className = `schedule-card ${isCompleted ? 'completed' : ''}`;

        const nextReleaseDate = (isCompleted || isRest) ? null : calculateNextReleaseDate(show.day, show.releaseTimeUTC);
        const nextTs = nextReleaseDate ? nextReleaseDate.getTime() : null;
        const localTimeFormatted = isRest
          ? 'Rest Day'
          : (show.releaseTimeUTC ? formatLocalSlot(show.day, show.releaseTimeUTC, activeDay === 'all') : 'Non-weekly');
        const initialCountdown = isCompleted
          ? { text: 'Completed', isNow: false }
          : (isRest ? { text: 'Resting', isNow: false } : formatCountdown(nextTs));

        const tagsHtml = (show.tags || [])
          .map(tag => `<span class="tag-pill">${escapeHtml(tag)}</span>`)
          .join('');

        const noteHtml = show.note ? `<p class="schedule-note">${escapeHtml(show.note)}</p>` : '';

        let badgeHtml = '';
        if (isCompleted) {
          badgeHtml = `
            <span class="schedule-countdown-badge completed-badge">
              <i data-lucide="check-circle-2" aria-hidden="true"></i>
              <span>Completed</span>
            </span>
          `;
        } else if (isRest) {
          badgeHtml = `
            <span class="schedule-countdown-badge resting-badge">
              <i data-lucide="coffee" aria-hidden="true"></i>
              <span>Resting</span>
            </span>
          `;
        } else if (show.day === 'nonweekly' || !show.releaseTimeUTC) {
          badgeHtml = `
            <span class="schedule-countdown-badge">
              <i data-lucide="calendar" aria-hidden="true"></i>
              <span>No fixed slot</span>
            </span>
          `;
        } else {
          badgeHtml = `
            <span class="schedule-countdown-badge ${initialCountdown.isNow ? 'releasing-now' : ''}" data-target-timestamp="${nextTs || ''}">
              <i data-lucide="clock" aria-hidden="true"></i>
              <span class="countdown-text">${escapeHtml(initialCountdown.text)}</span>
            </span>
          `;
        }

        const imageHtml = show.image
          ? `<img src="${escapeHtml(show.image)}" alt="${escapeHtml(show.show || 'Show poster')}" width="58" height="58" class="schedule-thumb" loading="lazy" decoding="async" onerror="this.style.display='none'">`
          : '';

        const utcDayShort = show.day && DAY_NAMES[show.day] !== undefined
          ? `${SHORT_WEEKDAYS[DAY_NAMES[show.day]]} `
          : '';

        card.innerHTML = `
          <div class="schedule-top-row">
            <div class="schedule-time-box">
              <div class="schedule-local-time">
                <i data-lucide="${isRest ? 'coffee' : 'clock-3'}" aria-hidden="true"></i>
                <span>${escapeHtml(localTimeFormatted)}</span>
              </div>
              ${(show.releaseTimeUTC && !isRest) ? `<span class="schedule-utc-time">${escapeHtml(utcDayShort + show.releaseTimeUTC)} UTC</span>` : ''}
            </div>
            ${badgeHtml}
          </div>

          <div class="schedule-main-info">
            ${imageHtml}
            <div class="schedule-text-info">
              <h2 class="schedule-show-name">${escapeHtml(show.show || 'Untitled Show')}</h2>
              ${noteHtml}
            </div>
          </div>

          ${tagsHtml ? `<div class="schedule-tags">${tagsHtml}</div>` : ''}
        `;

        scheduleGrid.appendChild(card);
      });

      refreshIcons();
      countdownInterval = setInterval(updateCountdowns, 1000);
    }

    function loadSchedule() {
      const retry = document.getElementById('retryScheduleBtn');
      if (retry) retry.disabled = true;
      fetchData('data/schedule.json')
        .then(data => {
          if (!Array.isArray(data)) throw new Error('Invalid schedule');
          scheduleData = data;
          const presentDays = new Set(scheduleData.map(s => (s.day || '').toLowerCase()));
          const availableDays = DAY_ORDER.filter(day => presentDays.has(day));

          if (availableDays.length === 0) {
            scheduleGrid.innerHTML = `
              <div class="schedule-empty">
                <i data-lucide="calendar-x" aria-hidden="true"></i>
                <span class="schedule-empty-title">No shows scheduled right now</span>
                <p>Check Discord for the latest release announcements.</p>
              </div>
            `;
            refreshIcons();
            return;
          }

          activeDay = availableDays.includes(currentUtcDayKey) ? currentUtcDayKey : availableDays[0];
          renderDayTabs(availableDays);
          renderScheduleGrid();
          if (retry) document.getElementById(`tab-${activeDay}`).focus();
        })
        .catch(() => {
          scheduleStatus.textContent = 'Could not load the schedule.';
          scheduleGrid.innerHTML = `
            <div class="schedule-error">
              <i data-lucide="alert-triangle" aria-hidden="true"></i>
              <span class="schedule-empty-title">Couldn't load the weekly lineup</span>
              <p>Check your connection and retry, or view release updates in Discord.</p>
              <button type="button" class="btn-action" id="retryScheduleBtn">
                <i data-lucide="refresh-cw" aria-hidden="true"></i>
                <span>Retry</span>
              </button>
            </div>
          `;
          refreshIcons();
          const retryBtn = document.getElementById('retryScheduleBtn');
          if (retryBtn) retryBtn.addEventListener('click', loadSchedule);
        });
    }

    loadSchedule();
  }
});
