(function (global) {
  'use strict';

  const VERSION = global.__AGU_VERSION__ || '1.0.0';
  const TABS = [
    { id: 'overview', label: 'Overview' },
    { id: 'models', label: 'Models & Modes' },
    { id: 'projects', label: 'Projects' },
    { id: 'data', label: 'Data' }
  ];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function renderBurndownSvg(poolReport) {
    const W = 560;
    const H = 175;
    const padL = 34;
    const padR = 14;
    const padT = 14;
    const padB = 24;
    const iw = W - padL - padR;
    const ih = H - padT - padB;
    const sx = (x) => (padL + x * iw).toFixed(1);
    const sy = (y) => (padT + ((100 - y) / 100) * ih).toFixed(1);

    const gridLines = [0, 25, 50, 75, 100].map((v) => {
      const y = sy(v);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(255,255,255,0.07)" stroke-width="1"/>` +
        `<text x="${padL - 6}" y="${Number(y) + 3}" fill="rgba(230,234,242,0.45)" font-size="10" text-anchor="end">${v}%</text>`;
    }).join('');

    const idealLine = `<line x1="${sx(0)}" y1="${sy(100)}" x2="${sx(1)}" y2="${sy(0)}" stroke="rgba(148,163,184,0.38)" stroke-width="1.5" stroke-dasharray="5 4"/>`;

    const actual = (poolReport.burndown && poolReport.burndown.actual) || [];
    const proj = (poolReport.burndown && poolReport.burndown.projection) || [];

    const actualPoly = actual.length >= 2
      ? `<polyline fill="none" stroke="#3b82f6" stroke-width="2.2" points="${actual.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')}"/>`
      : '';
    const actualDots = actual.map((p) =>
      `<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="3" fill="#60a5fa" stroke="#0f172a" stroke-width="1"/>`
    ).join('');

    const projColor = poolReport.status === 'burn' ? '#f87171' : (poolReport.status === 'watch' ? '#facc15' : '#4ade80');
    const projPoly = proj.length >= 2
      ? `<polyline fill="none" stroke="${projColor}" stroke-width="2" stroke-dasharray="4 4" points="${proj.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')}"/>`
      : '';

    const xLabels = ['Hét eleje', 'Közép', 'Reset'].map((lbl, idx) => {
      const x = sx(idx / 2);
      const anchor = idx === 0 ? 'start' : (idx === 2 ? 'end' : 'middle');
      return `<text x="${x}" y="${H - 6}" fill="rgba(230,234,242,0.45)" font-size="10" text-anchor="${anchor}">${lbl}</text>`;
    }).join('');

    return `<svg class="agu-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">` +
      gridLines + idealLine + actualPoly + projPoly + actualDots + xLabels +
      `</svg>`;
  }

  function renderPoolCard(title, p) {
    if (!p.hasData) {
      return `
        <div class="agu-card">
          <div class="agu-card-head">
            <span class="agu-card-title">${esc(title)}</span>
            <span class="agu-badge agu-badge-empty">Várakozás</span>
          </div>
          <div class="agu-empty">Gyűjtés folyamatban — az első kérések és Usage megnyitás után pontosul.</div>
        </div>`;
    }

    const badgeText = p.pacingDelta === null
      ? 'Aktív'
      : `${p.pacingDelta >= 0 ? '+' : ''}${p.pacingDelta}% pacing`;
    const badgeCls = `agu-badge-${p.status}`;
    const fillCls = `agu-fill-${p.status}`;
    const wPct = p.weeklyPct !== null ? p.weeklyPct : 0;

    return `
      <div class="agu-card">
        <div class="agu-card-head">
          <span class="agu-card-title">${esc(title)}</span>
          <span class="agu-badge ${badgeCls}">${esc(badgeText)}</span>
        </div>
        <div class="agu-pct-row">
          <span class="agu-pct-big">${p.weeklyPct !== null ? p.weeklyPct + '%' : '—'}</span>
          <span class="agu-sub">Heti reset: ${esc(p.weeklyResetIn)}</span>
        </div>
        <div class="agu-bar-track"><div class="agu-bar-fill ${fillCls}" style="width:${wPct}%"></div></div>
        <div class="agu-pct-row" style="margin-top:4px;">
          <span class="agu-sub">5h limit: <strong style="color:#e2e8f0">${p.fiveHourPct !== null ? p.fiveHourPct + '%' : '—'}</strong></span>
          <span class="agu-sub">Reset: ${esc(p.fiveHourResetIn)}</span>
        </div>
        <div class="agu-kv-grid">
          <div>
            <div class="agu-kv-label">Várható kifogyás</div>
            <div class="agu-kv-val">${esc(p.depletionLabel)}</div>
          </div>
          <div>
            <div class="agu-kv-label">Biztonságos napi keret</div>
            <div class="agu-kv-val">${p.safeDailyBudget !== null ? p.safeDailyBudget + '% / nap' : '—'}</div>
          </div>
        </div>
      </div>`;
  }

  function renderBars(rows, emptyMsg) {
    if (!rows || !rows.length) {
      return `<div class="agu-empty">${esc(emptyMsg)}</div>`;
    }
    const useDelta = rows.some((r) => r.totalDelta > 0);
    const maxVal = Math.max(...rows.map((r) => (useDelta ? r.totalDelta : r.count)), 1);

    return `<div class="agu-hbar-list">` + rows.map((r) => {
      const val = useDelta ? r.totalDelta : r.count;
      const pct = Math.max(4, Math.round((val / maxVal) * 100));
      const avgStr = r.avgDelta !== null ? ` • ~${r.avgDelta}%/kérés` : '';
      const statStr = useDelta ? `${r.totalDelta}% (${r.count} kérés${avgStr})` : `${r.count} kérés`;
      return `
        <div class="agu-hbar-row">
          <div class="agu-hbar-meta">
            <span class="agu-hbar-name" title="${esc(r.name)}">${esc(r.name)}</span>
            <span class="agu-hbar-stats">${esc(statStr)}</span>
          </div>
          <div class="agu-bar-track" style="margin-bottom:0;"><div class="agu-bar-fill" style="width:${pct}%"></div></div>
        </div>`;
    }).join('') + `</div>`;
  }

  function createUI(collector, analytics) {
    let activeTab = 'overview';
    let chartPool = 'gemini';
    let overlayEl = null;
    let confirmClear = false;

    function injectStyles(cssText) {
      if (document.getElementById('agu-styles')) return;
      const style = document.createElement('style');
      style.id = 'agu-styles';
      style.textContent = cssText;
      document.head.appendChild(style);
    }

    function closeModal() {
      if (!overlayEl) return;
      overlayEl.remove();
      overlayEl = null;
      confirmClear = false;
    }

    function renderTabBody(report) {
      if (activeTab === 'overview') {
        const alertsHtml = report.alerts.map((a) =>
          `<div class="agu-banner agu-banner-${esc(a.type)}"><strong>${esc(a.title)}</strong><span>${esc(a.message)}</span></div>`
        ).join('');
        const activePool = chartPool === 'claude' ? report.pools.claude : report.pools.gemini;
        return `
          ${alertsHtml}
          <div class="agu-grid-2">
            ${renderPoolCard('Gemini Models', report.pools.gemini)}
            ${renderPoolCard('Claude & GPT', report.pools.claude)}
          </div>
          <div class="agu-card">
            <div class="agu-card-head">
              <span class="agu-card-title">Heti Burn-down & Előrejelzés</span>
              <div class="agu-pill-group">
                <button class="agu-pill ${chartPool === 'gemini' ? 'agu-active' : ''}" data-agu-pool="gemini">Gemini</button>
                <button class="agu-pill ${chartPool === 'claude' ? 'agu-active' : ''}" data-agu-pool="claude">Claude & GPT</button>
              </div>
            </div>
            ${activePool.hasData
              ? `<div class="agu-chart-wrap">${renderBurndownSvg(activePool)}</div>`
              : `<div class="agu-empty">Gyűjtés folyamatban — nyisd meg párszor a View Usage ablakot a görbe kirajzolásához.</div>`}
          </div>`;
      }

      if (activeTab === 'models') {
        const m = report.breakdown.multipliers;
        const chips = [];
        if (m.highVsMedium !== null) chips.push(`High = ${m.highVsMedium}x Medium`);
        if (m.lowVsMedium !== null) chips.push(`Low = ${m.lowVsMedium}x Medium`);
        if (m.turboOverheadPct !== null) chips.push(`Turbo: ${m.turboOverheadPct >= 0 ? '+' : ''}${m.turboOverheadPct}%`);
        const chipsHtml = chips.length
          ? `<div class="agu-chips">${chips.map((c) => `<span class="agu-chip">${esc(c)}</span>`).join('')}</div>`
          : `<div class="agu-sub">Költségszorzók az első több-snapshotos ablakok után jelennek meg.</div>`;

        return `
          <div class="agu-card">
            <div class="agu-card-head"><span class="agu-card-title">Becsült költségszorzók</span></div>
            ${chipsHtml}
          </div>
          <div class="agu-card">
            <div class="agu-card-head"><span class="agu-card-title">Modellek szerint</span></div>
            ${renderBars(report.breakdown.byModel, 'Gyűjtés folyamatban — az első kérések után pontosul.')}
          </div>
          <div class="agu-grid-2">
            <div class="agu-card">
              <div class="agu-card-head"><span class="agu-card-title">Gondolkodási mód</span></div>
              ${renderBars(report.breakdown.byMode, 'Még nincs rögzített kérés.')}
            </div>
            <div class="agu-card">
              <div class="agu-card-head"><span class="agu-card-title">Turbo mód</span></div>
              ${renderBars(report.breakdown.byTurbo, 'Még nincs rögzített kérés.')}
            </div>
          </div>`;
      }

      if (activeTab === 'projects') {
        return `
          <div class="agu-card">
            <div class="agu-card-head"><span class="agu-card-title">Top 5 Projekt</span></div>
            ${renderBars(report.topProjects, 'Gyűjtés folyamatban — a projektek az első üzenetek után jelennek meg.')}
          </div>
          <div class="agu-card">
            <div class="agu-card-head"><span class="agu-card-title">Top 5 Beszélgetés</span></div>
            ${renderBars(report.topConversations, 'Még nincs rögzített beszélgetés.')}
          </div>`;
      }

      return `
        <div class="agu-card">
          <div class="agu-card-head"><span class="agu-card-title">Helyi adattár (90 napos ablak)</span></div>
          <div class="agu-kv-grid" style="margin-top:0;padding-top:0;border-top:none;">
            <div>
              <div class="agu-kv-label">Rögzített kvóta snapshotok</div>
              <div class="agu-kv-val">${report.counts.snapshots}</div>
            </div>
            <div>
              <div class="agu-kv-label">Rögzített kérések</div>
              <div class="agu-kv-val">${report.counts.events}</div>
            </div>
          </div>
          <div class="agu-actions" style="margin-top:14px;">
            <button class="agu-btn agu-btn-primary" data-agu-action="export-json">JSON export</button>
            <button class="agu-btn" data-agu-action="export-csv">CSV export</button>
            <button class="agu-btn agu-btn-danger" data-agu-action="clear">
              ${confirmClear ? 'Biztosan törlöd? Kattints újra' : 'Statisztika nullázása'}
            </button>
          </div>
        </div>`;
    }

    function renderModal() {
      if (!overlayEl) return;
      const report = analytics.computeAnalytics(collector.getStore());
      const currentTabObj = TABS.find((t) => t.id === activeTab) || TABS[0];

      overlayEl.innerHTML = `
        <div class="agu-modal" role="dialog" aria-modal="true" aria-label="Usage Analytics">
          <aside class="agu-sidebar">
            <div class="agu-brand">
              <span class="agu-brand-dot"></span>
              <span class="agu-brand-title">Usage Monitor</span>
            </div>
            ${TABS.map((t) =>
              `<button class="agu-nav-btn ${t.id === activeTab ? 'agu-active' : ''}" data-agu-tab="${t.id}">${esc(t.label)}</button>`
            ).join('')}
            <div class="agu-sidebar-footer">Antigravity Usage v${esc(VERSION)}</div>
          </aside>
          <section class="agu-main">
            <header class="agu-header">
              <h2>${esc(currentTabObj.label)}</h2>
              <button class="agu-close-btn" data-agu-action="close" aria-label="Bezárás">&times;</button>
            </header>
            <div class="agu-body">${renderTabBody(report)}</div>
          </section>
        </div>`;
    }

    function openModal() {
      if (overlayEl) {
        renderModal();
        return;
      }
      overlayEl = document.createElement('div');
      overlayEl.className = 'agu-overlay';
      overlayEl.addEventListener('click', (e) => {
        if (e.target === overlayEl) {
          closeModal();
          return;
        }
        const tabBtn = e.target.closest('[data-agu-tab]');
        if (tabBtn) {
          activeTab = tabBtn.getAttribute('data-agu-tab');
          confirmClear = false;
          renderModal();
          return;
        }
        const poolBtn = e.target.closest('[data-agu-pool]');
        if (poolBtn) {
          chartPool = poolBtn.getAttribute('data-agu-pool');
          renderModal();
          return;
        }
        const actBtn = e.target.closest('[data-agu-action]');
        if (actBtn) {
          const act = actBtn.getAttribute('data-agu-action');
          if (act === 'close') closeModal();
          else if (act === 'export-json') {
            const st = collector.getStore();
            downloadFile(`antigravity-usage-${Date.now()}.json`, analytics.buildJsonExport(st, analytics.computeAnalytics(st)), 'application/json');
          } else if (act === 'export-csv') {
            downloadFile(`antigravity-usage-${Date.now()}.csv`, analytics.buildCsvExport(collector.getStore()), 'text/csv;charset=utf-8');
          } else if (act === 'clear') {
            if (!confirmClear) {
              confirmClear = true;
              renderModal();
            } else {
              confirmClear = false;
              collector.clearData();
              renderModal();
            }
          }
        }
      });
      document.body.appendChild(overlayEl);
      renderModal();
    }

    function findUsagePopups() {
      const candidates = [];
      const nodes = document.querySelectorAll('[role="dialog"], [role="menu"], [data-radix-popper-content-wrapper], [class*="popover"], [class*="popup"], [class*="dropdown"], [class*="Usage"], div');
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        if (el.closest('.agu-overlay')) continue;
        if (el.childElementCount === 0 || el.childElementCount > 25) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 180 || rect.width > 560 || rect.height < 80 || rect.height > 680) continue;
        const txt = el.innerText || '';
        if (!/Weekly\s+limit/i.test(txt) && !/5\s*h(?:our)?\s+limit/i.test(txt)) continue;
        if (txt.length > 1800) continue;
        candidates.push(el);
      }
      return candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));
    }

    function injectMoreButton() {
      const popups = findUsagePopups();
      popups.forEach((popup) => {
        collector.scanElementForUsage(popup);
        if (popup.querySelector('[data-agu-more="1"]')) return;
        const wrap = document.createElement('div');
        wrap.className = 'agu-more-wrap';
        wrap.setAttribute('data-agu-more', '1');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'agu-more-btn';
        btn.textContent = 'More';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          try {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
          } catch (_) {}
          setTimeout(openModal, 40);
        });
        wrap.appendChild(btn);
        popup.appendChild(wrap);
      });
    }

    function start(cssText) {
      injectStyles(cssText);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlayEl) closeModal();
      });
      collector.subscribe(() => {
        if (overlayEl) renderModal();
      });

      let timer = null;
      const obs = new MutationObserver(() => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          injectMoreButton();
        }, 120);
      });
      obs.observe(document.documentElement || document.body, { childList: true, subtree: true });
      injectMoreButton();
    }

    return { start, openModal, closeModal, injectMoreButton };
  }

  global.__AGU_CREATE_UI__ = createUI;
})(typeof window !== 'undefined' ? window : globalThis);
