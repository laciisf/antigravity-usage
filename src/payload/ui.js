(function (global) {
  'use strict';

  const VERSION = global.__AGU_VERSION__ || '1.3.0';
  const ICONS = {
    overview: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>',
    projects: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12V4.5Z"/></svg>',
    models: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="5.5"/><path d="M8 2.5v11M2.5 8h11"/></svg>',
    budget: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.5l2.5 1.5"/></svg>',
    resets: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 8a5.5 5.5 0 1 1 1.6 3.9M2.5 12V8.5H6"/></svg>',
    activity: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1.5 9h3l2-5 3 8 2-3h3"/></svg>',
    data: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><ellipse cx="8" cy="4" rx="5.5" ry="2"/><path d="M2.5 4v4c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V4M2.5 8v4c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V8"/></svg>'
  };
  const TABS = [
    { id: 'overview', label: 'Overview' },
    { id: 'projects', label: 'Projects' },
    { id: 'models', label: 'Models & Modes' },
    { id: 'budget', label: 'Budget & Goals' },
    { id: 'resets', label: 'Sessions & Resets' },
    { id: 'activity', label: 'Activity' },
    { id: 'data', label: 'Data' }
  ];
  const CALC_MODELS = [
    { label: 'Gemini Neon', pool: 'gemini' },
    { label: 'Gemini Carbon', pool: 'gemini' },
    { label: 'Gemini Helium', pool: 'gemini' },
    { label: 'Orchestrator', pool: 'gemini' },
    { label: 'Claude Opus 5.5', pool: 'claude' },
    { label: 'Claude Sonnet 5.5', pool: 'claude' }
  ];
  const RANGES = ['24h', '7d', '30d', 'all'];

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

  function renderRingSvg(pct, status) {
    const r = 18;
    const c = 2 * Math.PI * r;
    const val = Math.max(0, Math.min(100, Number(pct) || 0));
    const offset = c * (1 - val / 100);
    const color = status === 'burn' ? '#f87171' : (status === 'watch' ? '#facc15' : '#4ade80');
    return `<svg class="agu-ring" viewBox="0 0 48 48">
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round"
        stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 24 24)"/>
    </svg>`;
  }

  function renderBurndownSvg(poolReport) {
    const W = 400, H = 150, padL = 32, padR = 12, padT = 10, padB = 20;
    const iw = W - padL - padR, ih = H - padT - padB;
    const sx = (x) => (padL + x * iw).toFixed(1);
    const sy = (y) => (padT + ((100 - y) / 100) * ih).toFixed(1);

    const grid = [0, 25, 50, 75, 100].map((v) => {
      const y = sy(v);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>` +
        `<text x="${padL - 5}" y="${Number(y) + 3}" fill="#71717a" font-size="9.5" text-anchor="end">${v}%</text>`;
    }).join('');

    const ideal = `<line x1="${sx(0)}" y1="${sy(100)}" x2="${sx(1)}" y2="${sy(0)}" stroke="rgba(161,161,170,0.3)" stroke-width="1.2" stroke-dasharray="4 4"/>`;
    const actual = (poolReport.burndown && poolReport.burndown.actual) || [];
    const proj = (poolReport.burndown && poolReport.burndown.projection) || [];

    let area = '';
    if (actual.length >= 2) {
      const first = actual[0], last = actual[actual.length - 1];
      const pts = actual.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ');
      area = `<polygon fill="url(#aguGrad)" points="${sx(first.x)},${sy(0)} ${pts} ${sx(last.x)},${sy(0)}"/>`;
    }
    const actualPoly = actual.length >= 2
      ? `<polyline fill="none" stroke="#60a5fa" stroke-width="2" points="${actual.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')}"/>`
      : '';
    const dots = actual.map((p) => `<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="2.8" fill="#93c5fd"/>`).join('');
    const pCol = poolReport.status === 'burn' ? '#f87171' : (poolReport.status === 'watch' ? '#facc15' : '#4ade80');
    const projPoly = proj.length >= 2
      ? `<polyline fill="none" stroke="${pCol}" stroke-width="1.8" stroke-dasharray="4 3" points="${proj.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')}"/>`
      : '';
    const labels = ['Week start', 'Mid-week', 'Reset'].map((lbl, idx) =>
      `<text x="${sx(idx / 2)}" y="${H - 4}" fill="#71717a" font-size="9.5" text-anchor="${idx === 0 ? 'start' : idx === 2 ? 'end' : 'middle'}">${lbl}</text>`
    ).join('');

    return `<svg class="agu-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs><linearGradient id="aguGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3b82f6" stop-opacity="0.22"/><stop offset="100%" stop-color="#3b82f6" stop-opacity="0"/></linearGradient></defs>
      ${grid}${ideal}${area}${actualPoly}${projPoly}${dots}${labels}
    </svg>`;
  }

  function renderSparkBarsSvg(items, height) {
    const W = 560, H = height || 92, padB = 18, padT = 8;
    const maxV = Math.max(...items.map((i) => i.count), 1);
    const step = W / items.length;
    const barW = Math.max(4, step * 0.58);
    const bars = items.map((item, idx) => {
      const bh = Math.max(2, ((item.count / maxV) * (H - padB - padT)));
      const x = (idx * step + (step - barW) / 2).toFixed(1);
      const y = (H - padB - bh).toFixed(1);
      const fill = item.count > 0 ? 'rgba(96,165,250,0.78)' : 'rgba(255,255,255,0.06)';
      const lbl = item.label ? `<text x="${(idx * step + step / 2).toFixed(1)}" y="${H - 4}" fill="#71717a" font-size="9.5" text-anchor="middle">${esc(item.label)}</text>` : '';
      return `<rect x="${x}" y="${y}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2.5" fill="${fill}"><title>${esc(item.title || item.label || '')}: ${item.count}</title></rect>${lbl}`;
    }).join('');
    return `<svg class="agu-spark-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars}</svg>`;
  }

  function renderPoolCard(title, p) {
    if (!p.hasData) {
      return `<div class="agu-card">
        <div class="agu-card-head"><span class="agu-card-title">${esc(title)}</span><span class="agu-badge agu-badge-empty">Waiting</span></div>
        <div class="agu-empty">Hover View Usage once to capture this pool.</div>
      </div>`;
    }
    const badgeText = p.pacingDelta === null ? 'Active' : `${p.pacingDelta >= 0 ? '+' : ''}${p.pacingDelta}% pacing`;
    const fiveW = p.fiveHourPct !== null ? p.fiveHourPct : 0;
    return `<div class="agu-card">
      <div class="agu-card-head">
        <span class="agu-card-title">${esc(title)}</span>
        <span class="agu-badge agu-badge-${p.status}">${esc(badgeText)}</span>
      </div>
      <div class="agu-pool-top">
        ${renderRingSvg(p.weeklyPct, p.status)}
        <div style="flex:1;min-width:0;">
          <div class="agu-pct-big">${p.weeklyPct !== null ? p.weeklyPct + '%' : '—'} <span class="agu-sub" style="font-weight:400;">weekly left</span></div>
          <div class="agu-sub" style="margin-top:2px;">Resets in ${esc(p.weeklyResetIn)}</div>
        </div>
      </div>
      <div class="agu-meter-row">
        <div class="agu-meter-label"><span>5h window${p.fiveHourResetIn !== '—' ? ' · resets in ' + esc(p.fiveHourResetIn) : ''}</span><strong style="color:#e4e4e7">${p.fiveHourPct !== null ? p.fiveHourPct + '%' : '—'}</strong></div>
        <div class="agu-bar-track"><div class="agu-bar-fill" style="width:${fiveW}%"></div></div>
      </div>
      <div class="agu-kv-grid">
        <div><div class="agu-kv-label">Est. depletion</div><div class="agu-kv-val">${esc(p.depletionLabel)}</div></div>
        <div><div class="agu-kv-label">Safe budget</div><div class="agu-kv-val">${esc(p.safeBudgetLabel)}</div></div>
      </div>
    </div>`;
  }

  function renderBars(rows, emptyMsg) {
    if (!rows || !rows.length) return `<div class="agu-empty">${esc(emptyMsg)}</div>`;
    const useDelta = rows.some((r) => r.totalDelta > 0);
    const maxVal = Math.max(...rows.map((r) => (useDelta ? r.totalDelta : r.count)), 1);
    return `<div class="agu-hbar-list">` + rows.map((r) => {
      const val = useDelta ? r.totalDelta : r.count;
      const pct = Math.max(4, Math.round((val / maxVal) * 100));
      const share = typeof r.sharePct === 'number' ? ` · ${r.sharePct}%` : '';
      const avgStr = r.avgDelta !== null ? ` (~${r.avgDelta}%/req)` : '';
      const statStr = useDelta ? `${r.totalDelta}% · ${r.count} reqs${avgStr}` : `${r.count} reqs${share}`;
      return `<div class="agu-hbar-row">
        <div class="agu-hbar-meta">
          <span class="agu-hbar-name" title="${esc(r.name)}">${esc(r.name)}</span>
          <span class="agu-hbar-stats">${esc(statStr)}</span>
        </div>
        <div class="agu-bar-track"><div class="agu-bar-fill" style="width:${pct}%"></div></div>
      </div>`;
    }).join('') + `</div>`;
  }

  function createUI(collector, analytics) {
    let activeTab = 'overview';
    let activeRange = '7d';
    let chartPool = 'gemini';
    let selectedProject = null;
    let activityFilterProj = 'all';
    let calcModel = 'Gemini Neon';
    let calcMode = 'Medium';
    let calcTurbo = false;
    let overlayEl = null;
    let tickTimer = null;
    let confirmClear = false;

    function showToast(kind, message) {
      let wrap = document.getElementById('agu-toast-wrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'agu-toast-wrap';
        wrap.className = 'agu-toast-wrap';
        document.body.appendChild(wrap);
      }
      const el = document.createElement('div');
      el.className = `agu-toast ${kind === 'warn' ? 'agu-toast-warn' : ''}`;
      el.textContent = message;
      wrap.appendChild(el);
      setTimeout(() => { el.remove(); }, 5000);
    }

    function injectStyles(cssText) {
      if (document.getElementById('agu-styles')) return;
      const style = document.createElement('style');
      style.id = 'agu-styles';
      style.textContent = cssText;
      document.head.appendChild(style);
    }

    function closeModal() {
      if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
      if (!overlayEl) return;
      overlayEl.remove();
      overlayEl = null;
      confirmClear = false;
    }

    function renderOverview(report) {
      const alertsHtml = report.alerts.map((a) =>
        `<div class="agu-banner agu-banner-${esc(a.type)}"><strong>${esc(a.title)}:</strong><span>${esc(a.message)}</span></div>`
      ).join('');
      const activePool = chartPool === 'claude' ? report.pools.claude : report.pools.gemini;
      const topModel = report.breakdown.byModel[0];
      const topProj = report.projectDetails[0];

      return `
        <div class="agu-kpi-strip">
          <div class="agu-kpi"><div class="agu-kv-label">Gemini Weekly</div><div class="agu-kpi-val">${report.pools.gemini.weeklyPct !== null ? report.pools.gemini.weeklyPct + '%' : '—'}</div></div>
          <div class="agu-kpi"><div class="agu-kv-label">Claude & GPT</div><div class="agu-kpi-val">${report.pools.claude.weeklyPct !== null ? report.pools.claude.weeklyPct + '%' : '—'}</div></div>
          <div class="agu-kpi"><div class="agu-kv-label">Requests (${esc(report.range)})</div><div class="agu-kpi-val">${report.counts.events}</div></div>
          <div class="agu-kpi"><div class="agu-kv-label">Top Model</div><div class="agu-kpi-val" style="font-size:14px;padding-top:3px;" title="${esc(topModel ? topModel.name : '')}">${esc(topModel ? topModel.name : '—')}</div></div>
        </div>
        ${alertsHtml}
        <div class="agu-grid-2">
          ${renderPoolCard('Gemini Models', report.pools.gemini)}
          ${renderPoolCard('Claude & GPT', report.pools.claude)}
        </div>
        <div class="agu-grid-2">
          <div class="agu-card">
            <div class="agu-card-head">
              <span class="agu-card-title">Burn-down & Forecast</span>
              <div class="agu-pill-group">
                <button class="agu-pill ${chartPool === 'gemini' ? 'agu-active' : ''}" data-agu-pool="gemini">Gemini</button>
                <button class="agu-pill ${chartPool === 'claude' ? 'agu-active' : ''}" data-agu-pool="claude">Claude</button>
              </div>
            </div>
            ${activePool.hasData
              ? `${renderBurndownSvg(activePool)}
                 <div class="agu-legend">
                   <span><i class="agu-legend-dot" style="background:#71717a"></i>Ideal</span>
                   <span><i class="agu-legend-dot" style="background:#60a5fa"></i>Actual</span>
                   <span><i class="agu-legend-dot" style="background:#4ade80"></i>Forecast</span>
                 </div>`
              : `<div class="agu-empty">Hover View Usage to start plotting your burn-down curve.</div>`}
          </div>
          <div class="agu-card">
            <div class="agu-card-head">
              <span class="agu-card-title">${topProj ? 'Top Models' : 'Quick Breakdown'}</span>
              <button class="agu-link-btn" data-agu-tab="projects">Inspect projects &rsaquo;</button>
            </div>
            ${renderBars(report.breakdown.byModel.slice(0, 4), 'Send a prompt to start tracking models & projects automatically.')}
          </div>
        </div>`;
    }

    function renderProjects(report) {
      const projs = report.projectDetails || [];
      if (!projs.length) {
        return `<div class="agu-card"><div class="agu-empty">No project activity recorded in this range yet. Send a message in any workspace to start tracking which models run per project.</div></div>`;
      }
      if (!selectedProject || !projs.some((p) => p.name === selectedProject)) {
        selectedProject = projs[0].name;
      }
      const current = projs.find((p) => p.name === selectedProject) || projs[0];

      return `
        <div class="agu-card">
          <div class="agu-card-head"><span class="agu-card-title">Workspaces & Projects</span><span class="agu-sub">${projs.length} tracked</span></div>
          <div class="agu-proj-pills">
            ${projs.map((p) => `<button class="agu-proj-chip ${p.name === current.name ? 'agu-active' : ''}" data-agu-proj="${esc(p.name)}">
              <span>${esc(p.name)}</span>
              <span class="agu-sub">${p.count}</span>
            </button>`).join('')}
          </div>
        </div>
        <div class="agu-grid-3">
          <div class="agu-card"><div class="agu-kv-label">Requests (${esc(report.range)})</div><div class="agu-kpi-val">${current.count}</div></div>
          <div class="agu-card"><div class="agu-kv-label">Est. quota used</div><div class="agu-kpi-val">${current.totalDelta > 0 ? current.totalDelta + '%' : 'Calibrating'}</div></div>
          <div class="agu-card"><div class="agu-kv-label">Turbo share</div><div class="agu-kpi-val">${current.turboRatePct}%</div></div>
        </div>
        <div class="agu-grid-2">
          <div class="agu-card">
            <div class="agu-card-head"><span class="agu-card-title">Models in "${esc(current.name)}"</span></div>
            ${renderBars(current.models, 'No models recorded yet.')}
          </div>
          <div class="agu-card">
            <div class="agu-card-head"><span class="agu-card-title">Thinking Modes</span></div>
            ${renderBars(current.modes, 'No modes recorded yet.')}
          </div>
        </div>
        <div class="agu-card">
          <div class="agu-card-head"><span class="agu-card-title">Top Conversations in "${esc(current.name)}"</span></div>
          ${renderBars(current.conversations, 'No conversations recorded yet.')}
        </div>`;
    }

    function renderModels(report) {
      const m = report.breakdown.multipliers;
      const chips = [];
      if (m.highVsMedium !== null) chips.push(`High = ${m.highVsMedium}x Medium`);
      if (m.lowVsMedium !== null) chips.push(`Low = ${m.lowVsMedium}x Medium`);
      if (m.turboOverheadPct !== null) chips.push(`Turbo: ${m.turboOverheadPct >= 0 ? '+' : ''}${m.turboOverheadPct}%`);
      return `
        <div class="agu-card">
          <div class="agu-card-head"><span class="agu-card-title">Estimated Cost Multipliers</span></div>
          ${chips.length
            ? `<div class="agu-chips">${chips.map((c) => `<span class="agu-chip">${esc(c)}</span>`).join('')}</div>`
            : `<div class="agu-sub">Multipliers calibrate automatically after multiple quota snapshots.</div>`}
        </div>
        <div class="agu-card">
          <div class="agu-card-head"><span class="agu-card-title">Usage by Model</span></div>
          ${renderBars(report.breakdown.byModel, 'Collecting data — will populate after your first requests.')}
        </div>
        <div class="agu-grid-2">
          <div class="agu-card"><div class="agu-card-head"><span class="agu-card-title">Thinking Mode</span></div>${renderBars(report.breakdown.byMode, 'No requests yet.')}</div>
          <div class="agu-card"><div class="agu-card-head"><span class="agu-card-title">Turbo Mode</span></div>${renderBars(report.breakdown.byTurbo, 'No requests yet.')}</div>
        </div>`;
    }

    function renderActivity(report) {
      const act = report.activity;
      const hourlyItems = act.hourly.map((c, h) => ({ count: c, label: h % 4 === 0 ? `${h}h` : '', title: `${h}:00` }));
      const projs = ['all', ...(report.projectDetails || []).map((p) => p.name)];
      const filtered = activityFilterProj === 'all'
        ? act.recent
        : act.recent.filter((e) => (e.project || 'Default Workspace') === activityFilterProj);

      return `
        <div class="agu-grid-2">
          <div class="agu-card"><div class="agu-card-head"><span class="agu-card-title">Last 7 Days Volume</span><span class="agu-sub">${report.counts.events} reqs</span></div>${renderSparkBarsSvg(act.last7Days, 92)}</div>
          <div class="agu-card"><div class="agu-card-head"><span class="agu-card-title">Hourly Rhythm</span><span class="agu-sub">Peak: ${esc(act.peakHourLabel)}</span></div>${renderSparkBarsSvg(hourlyItems, 92)}</div>
        </div>
        <div class="agu-card">
          <div class="agu-card-head">
            <span class="agu-card-title">Recent Requests</span>
            <select class="agu-select" data-agu-act-filter="1">
              ${projs.map((p) => `<option value="${esc(p)}" ${p === activityFilterProj ? 'selected' : ''}>${p === 'all' ? 'All projects' : esc(p)}</option>`).join('')}
            </select>
          </div>
          ${filtered.length ? `<table class="agu-table">
            <thead><tr><th>Time</th><th>Project</th><th>Model</th><th>Mode</th><th>Est.</th></tr></thead>
            <tbody>${filtered.slice(0, 20).map((e) => `<tr>
              <td>${esc(e.timeLabel)}</td>
              <td title="${esc(e.project)}">${esc(e.project)}</td>
              <td title="${esc(e.model)}">${esc(e.model)}</td>
              <td>${esc(e.mode)}${e.turbo ? ' · Turbo' : ''}</td>
              <td>${typeof e.attributedDelta === 'number' ? e.attributedDelta + '%' : '—'}</td>
            </tr>`).join('')}</tbody>
          </table>` : `<div class="agu-empty">No recent requests recorded yet.</div>`}
        </div>`;
    }

    function renderBudget(report) {
      const prefs = report.prefs || { dailyCapPct: 15, lowWarnPct: 20, toastsEnabled: true };
      const todayUsed = report.today ? report.today.todayUsedPct : 0;
      const cap = Math.max(1, Number(prefs.dailyCapPct) || 15);
      const pctOfCap = Math.min(100, Math.round((todayUsed / cap) * 100));
      const capStatus = todayUsed > cap ? 'burn' : (todayUsed >= cap * 0.8 ? 'watch' : 'safe');

      const modelMeta = CALC_MODELS.find((m) => m.label === calcModel) || CALC_MODELS[0];
      const est = analytics.estimateRemainingPrompts(collector.getStore(), modelMeta.pool, calcModel, calcMode, calcTurbo);

      return `
        <div class="agu-card">
          <div class="agu-card-head">
            <span class="agu-card-title">Today's Daily Budget</span>
            <span class="agu-badge agu-badge-${capStatus}">${todayUsed}% / ${cap}% cap</span>
          </div>
          <div class="agu-bar-track" style="height:8px;margin-bottom:8px;">
            <div class="agu-bar-fill" style="width:${pctOfCap}%;background:${capStatus === 'burn' ? '#f87171' : (capStatus === 'watch' ? '#facc15' : '#4ade80')}"></div>
          </div>
          <div class="agu-sub">${report.today.todayRequests} requests logged today · ${todayUsed > cap ? 'Over daily budget target' : `${Math.max(0, Math.round((cap - todayUsed) * 10) / 10)}% remaining in today's cap`}</div>
        </div>
        <div class="agu-card">
          <div class="agu-card-head">
            <span class="agu-card-title">What-If Prompt Calculator ("How many prompts left?")</span>
            <span class="agu-badge agu-badge-empty">${est.calibrated ? 'Calibrated' : 'Estimated'}</span>
          </div>
          <div class="agu-calc-grid">
            <select class="agu-select" data-agu-calc="model">
              ${CALC_MODELS.map((m) => `<option value="${esc(m.label)}" ${m.label === calcModel ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}
            </select>
            <select class="agu-select" data-agu-calc="mode">
              ${['Low', 'Medium', 'High', 'XHigh'].map((m) => `<option value="${m}" ${m === calcMode ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
            <button class="agu-proj-chip ${calcTurbo ? 'agu-active' : ''}" data-agu-calc-turbo="1">Turbo: ${calcTurbo ? 'ON' : 'OFF'}</button>
          </div>
          <div class="agu-grid-3">
            <div class="agu-kpi"><div class="agu-kv-label">Est. Weekly Prompts</div><div class="agu-kpi-val">${est.weeklyPrompts !== null ? '~' + est.weeklyPrompts : '—'}</div></div>
            <div class="agu-kpi"><div class="agu-kv-label">Est. 5h Prompts</div><div class="agu-kpi-val">${est.fiveHourPrompts !== null ? '~' + est.fiveHourPrompts : '—'}</div></div>
            <div class="agu-kpi"><div class="agu-kv-label">Est. Cost / Prompt</div><div class="agu-kpi-val">~${est.pctPerReq}%</div></div>
          </div>
        </div>
        <div class="agu-card">
          <div class="agu-card-head"><span class="agu-card-title">Budget & Notification Settings</span></div>
          <div class="agu-form-row">
            <div><div>Daily quota cap (%)</div><div class="agu-sub">Target max weekly % to spend per day</div></div>
            <input class="agu-input" type="number" min="1" max="100" value="${cap}" data-agu-pref="dailyCapPct"/>
          </div>
          <div class="agu-form-row">
            <div><div>Low-quota alert threshold (%)</div><div class="agu-sub">Show toast when a pool crosses below this %</div></div>
            <input class="agu-input" type="number" min="1" max="90" value="${prefs.lowWarnPct}" data-agu-pref="lowWarnPct"/>
          </div>
          <div class="agu-form-row">
            <div><div>Reset & low-quota toast alerts</div><div class="agu-sub">Subtle bottom-right notification on resets or low quota</div></div>
            <button class="agu-proj-chip ${prefs.toastsEnabled ? 'agu-active' : ''}" data-agu-pref-toast="1">${prefs.toastsEnabled ? 'Enabled' : 'Disabled'}</button>
          </div>
        </div>`;
    }

    function renderResets(report) {
      const now = Date.now();
      const g = report.pools.gemini;
      const c = report.pools.claude;
      const sess = report.sessions || { activeDays: 0, sessionCount: 0, avgReqsPerSession: 0, busiestWeekday: '—', heavyUsagePct: 0, resets: [] };

      return `
        <div class="agu-grid-2">
          <div class="agu-card">
            <div class="agu-card-head"><span class="agu-card-title">Gemini Reset Timers</span><span class="agu-sub">Live</span></div>
            <div class="agu-kv-grid" style="margin-top:0;padding-top:0;border-top:none;">
              <div><div class="agu-kv-label">Weekly reset</div><div class="agu-countdown">${esc(analytics.formatCountdownLive(g.weeklyResetAt ? g.weeklyResetAt - now : null))}</div></div>
              <div><div class="agu-kv-label">5h reset</div><div class="agu-countdown">${esc(analytics.formatCountdownLive(g.fiveHourResetAt ? g.fiveHourResetAt - now : null))}</div></div>
            </div>
          </div>
          <div class="agu-card">
            <div class="agu-card-head"><span class="agu-card-title">Claude & GPT Reset Timers</span><span class="agu-sub">Live</span></div>
            <div class="agu-kv-grid" style="margin-top:0;padding-top:0;border-top:none;">
              <div><div class="agu-kv-label">Weekly reset</div><div class="agu-countdown">${esc(analytics.formatCountdownLive(c.weeklyResetAt ? c.weeklyResetAt - now : null))}</div></div>
              <div><div class="agu-kv-label">5h reset</div><div class="agu-countdown">${esc(analytics.formatCountdownLive(c.fiveHourResetAt ? c.fiveHourResetAt - now : null))}</div></div>
            </div>
          </div>
        </div>
        <div class="agu-kpi-strip">
          <div class="agu-kpi"><div class="agu-kv-label">Active Days</div><div class="agu-kpi-val">${sess.activeDays}</div></div>
          <div class="agu-kpi"><div class="agu-kv-label">Coding Sessions</div><div class="agu-kpi-val">${sess.sessionCount}</div></div>
          <div class="agu-kpi"><div class="agu-kv-label">Avg Reqs / Session</div><div class="agu-kpi-val">${sess.avgReqsPerSession}</div></div>
          <div class="agu-kpi"><div class="agu-kv-label">High / Turbo Share</div><div class="agu-kpi-val">${sess.heavyUsagePct}%</div></div>
        </div>
        <div class="agu-card">
          <div class="agu-card-head"><span class="agu-card-title">Detected Quota Resets</span><span class="agu-sub">${sess.resets.length} logged</span></div>
          ${sess.resets.length ? `<table class="agu-table">
            <thead><tr><th>Time</th><th>Pool</th><th>Window</th><th>Transition</th><th>Note</th></tr></thead>
            <tbody>${sess.resets.map((r) => `<tr>
              <td>${esc(r.timeLabel)}</td>
              <td>${r.pool === 'claude' ? 'Claude & GPT' : 'Gemini'}</td>
              <td>${r.window === 'weekly' ? 'Weekly' : '5h'}</td>
              <td>${r.fromPct}% &rarr; ${r.toPct}%</td>
              <td>${r.duringGeneration ? '<span class="agu-badge agu-badge-watch">Mid-generation</span>' : '<span class="agu-sub">Clean reset</span>'}</td>
            </tr>`).join('')}</tbody>
          </table>` : `<div class="agu-empty">No resets detected yet. Mid-generation and idle resets are automatically detected and logged here without corrupting burn rates.</div>`}
        </div>`;
    }

    function renderData(report) {
      return `<div class="agu-card">
        <div class="agu-card-head"><span class="agu-card-title">Local Storage (90-day rolling window)</span></div>
        <div class="agu-kv-grid" style="margin-top:0;padding-top:0;border-top:none;">
          <div><div class="agu-kv-label">Quota snapshots</div><div class="agu-kv-val">${report.counts.snapshots}</div></div>
          <div><div class="agu-kv-label">Tracked requests (total)</div><div class="agu-kv-val">${report.counts.totalEvents}</div></div>
        </div>
        <div class="agu-actions">
          <button class="agu-btn agu-btn-primary" data-agu-action="export-json">Export JSON</button>
          <button class="agu-btn" data-agu-action="export-csv">Export CSV</button>
          <button class="agu-btn agu-btn-danger" data-agu-action="clear">${confirmClear ? 'Click again to confirm reset' : 'Reset local data'}</button>
        </div>
      </div>`;
    }

    function renderModal() {
      if (!overlayEl) return;
      const report = analytics.computeAnalytics(collector.getStore(), Date.now(), activeRange);
      const tabObj = TABS.find((t) => t.id === activeTab) || TABS[0];
      let body = '';
      if (activeTab === 'overview') body = renderOverview(report);
      else if (activeTab === 'projects') body = renderProjects(report);
      else if (activeTab === 'models') body = renderModels(report);
      else if (activeTab === 'budget') body = renderBudget(report);
      else if (activeTab === 'resets') body = renderResets(report);
      else if (activeTab === 'activity') body = renderActivity(report);
      else body = renderData(report);

      overlayEl.innerHTML = `
        <div class="agu-modal" role="dialog" aria-modal="true" aria-label="Usage Analytics">
          <aside class="agu-sidebar">
            <div class="agu-brand">
              <span class="agu-brand-icon">${ICONS.activity}</span>
              <span class="agu-brand-title">Usage Monitor</span>
            </div>
            ${TABS.map((t) => `<button class="agu-nav-btn ${t.id === activeTab ? 'agu-active' : ''}" data-agu-tab="${t.id}">${ICONS[t.id]}<span>${esc(t.label)}</span></button>`).join('')}
            <div class="agu-sidebar-footer">
              <span class="agu-kbd">Ctrl+Shift+U</span>
              <span>v${esc(VERSION)} · Local only</span>
            </div>
          </aside>
          <section class="agu-main">
            <header class="agu-header">
              <h2>${esc(tabObj.label)}</h2>
              <div class="agu-header-right">
                <div class="agu-pill-group">
                  ${RANGES.map((r) => `<button class="agu-pill ${r === activeRange ? 'agu-active' : ''}" data-agu-range="${r}">${r === 'all' ? 'All' : r}</button>`).join('')}
                </div>
                <button class="agu-close-btn" data-agu-action="close" aria-label="Close">&times;</button>
              </div>
            </header>
            <div class="agu-body">${body}</div>
          </section>
        </div>`;
    }

    function openModal() {
      if (overlayEl) { renderModal(); return; }
      overlayEl = document.createElement('div');
      overlayEl.className = 'agu-overlay';
      overlayEl.addEventListener('change', (e) => {
        if (!e.target) return;
        if (e.target.getAttribute('data-agu-act-filter')) {
          activityFilterProj = e.target.value;
          renderModal();
        } else if (e.target.getAttribute('data-agu-calc') === 'model') {
          calcModel = e.target.value;
          renderModal();
        } else if (e.target.getAttribute('data-agu-calc') === 'mode') {
          calcMode = e.target.value;
          renderModal();
        } else if (e.target.getAttribute('data-agu-pref')) {
          const key = e.target.getAttribute('data-agu-pref');
          const num = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 15));
          collector.updatePrefs({ [key]: num });
        }
      });
      overlayEl.addEventListener('click', (e) => {
        if (e.target === overlayEl) { closeModal(); return; }
        if (e.target.closest('[data-agu-calc-turbo]')) { calcTurbo = !calcTurbo; renderModal(); return; }
        if (e.target.closest('[data-agu-pref-toast]')) {
          const cur = collector.getStore().prefs || {};
          collector.updatePrefs({ toastsEnabled: !cur.toastsEnabled });
          return;
        }
        const tabBtn = e.target.closest('[data-agu-tab]');
        if (tabBtn) { activeTab = tabBtn.getAttribute('data-agu-tab'); confirmClear = false; renderModal(); return; }
        const rangeBtn = e.target.closest('[data-agu-range]');
        if (rangeBtn) { activeRange = rangeBtn.getAttribute('data-agu-range'); renderModal(); return; }
        const poolBtn = e.target.closest('[data-agu-pool]');
        if (poolBtn) { chartPool = poolBtn.getAttribute('data-agu-pool'); renderModal(); return; }
        const projBtn = e.target.closest('[data-agu-proj]');
        if (projBtn) { selectedProject = projBtn.getAttribute('data-agu-proj'); renderModal(); return; }
        const actBtn = e.target.closest('[data-agu-action]');
        if (actBtn) {
          const act = actBtn.getAttribute('data-agu-action');
          if (act === 'close') closeModal();
          else if (act === 'export-json') {
            const st = collector.getStore();
            downloadFile(`antigravity-usage-${Date.now()}.json`, analytics.buildJsonExport(st, analytics.computeAnalytics(st, Date.now(), 'all')), 'application/json');
          } else if (act === 'export-csv') {
            downloadFile(`antigravity-usage-${Date.now()}.csv`, analytics.buildCsvExport(collector.getStore()), 'text/csv;charset=utf-8');
          } else if (act === 'clear') {
            if (!confirmClear) { confirmClear = true; renderModal(); }
            else { confirmClear = false; collector.clearData(); renderModal(); }
          }
        }
      });
      document.body.appendChild(overlayEl);
      renderModal();
      if (!tickTimer) {
        tickTimer = setInterval(() => {
          if (overlayEl && activeTab === 'resets') renderModal();
        }, 1000);
      }
    }

    function isStyledCard(el) {
      try {
        const cs = global.getComputedStyle(el);
        if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
        const bg = cs.backgroundColor || '';
        const hasBg = bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)';
        const hasBorder = parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderRadius) > 0;
        return hasBg && hasBorder;
      } catch (_) {
        return false;
      }
    }

    function findModelMenuRoot() {
      const nodes = document.querySelectorAll('div, section, [role="dialog"], [role="menu"]');
      const matches = [];
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        if (el.closest('.agu-overlay')) continue;
        if (el.querySelector('textarea, input, [contenteditable="true"], [role="textbox"]')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 200 || rect.width > 500 || rect.height < 160 || rect.height > 760) continue;
        const txt = el.innerText || '';
        if (txt.length > 2200) continue;
        if (!/\bView\s+Usage\b/i.test(txt)) continue;
        if (!/(Gemini\s+Neon|Gemini\s+Carbon|Claude\s+Opus|Claude\s+Sonnet|Upgrade\s+to\s+AI)/i.test(txt)) continue;
        if (!isStyledCard(el)) continue;
        matches.push({ el, area: rect.width * rect.height });
      }
      if (!matches.length) return null;
      matches.sort((a, b) => a.area - b.area);
      return matches[0].el;
    }

    function scanUsageSubmenuReadOnly() {
      const nodes = document.querySelectorAll('div, section, [role="dialog"], [role="menu"]');
      let best = null;
      let bestArea = Infinity;
      let bestHasBoth = false;
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        if (el.closest('.agu-overlay')) continue;
        if (el.querySelector('textarea, input, [contenteditable="true"], [role="textbox"]')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 200 || rect.width > 520 || rect.height < 100 || rect.height > 660) continue;
        const txt = el.innerText || '';
        if (txt.length > 1600) continue;
        if (!/Weekly\s+limit/i.test(txt) || !/5\s*h(?:our)?\s+limit/i.test(txt)) continue;
        const hasBoth = /Gemini\s+Models/i.test(txt) && /Claude\s+and\s+GPT/i.test(txt);
        const area = rect.width * rect.height;
        if ((hasBoth && !bestHasBoth) || (hasBoth === bestHasBoth && area < bestArea)) {
          bestHasBoth = hasBoth;
          bestArea = area;
          best = el;
        }
      }
      if (best) collector.scanElementForUsage(best);
    }

    function injectMoreButton() {
      scanUsageSubmenuReadOnly();
      const menu = findModelMenuRoot();
      if (!menu) return;
      if (menu.querySelector('[data-agu-more="1"]')) return;
      const wrap = document.createElement('div');
      wrap.className = 'agu-more-wrap';
      wrap.setAttribute('data-agu-more', '1');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agu-more-btn';
      btn.innerHTML = '<span>Usage analytics</span><span>More &rsaquo;</span>';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); } catch (_) {}
        setTimeout(openModal, 15);
      });
      wrap.appendChild(btn);
      menu.appendChild(wrap);
    }

    function start(cssText) {
      injectStyles(cssText);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlayEl) closeModal();
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'u') {
          e.preventDefault();
          if (overlayEl) closeModal();
          else openModal();
        }
      });
      document.addEventListener('click', (e) => {
        const target = e.target && e.target.closest && e.target.closest('button, [role="menuitem"], div');
        if (target && !target.closest('.agu-overlay')) {
          const txt = (target.innerText || '').trim();
          if (/^View\s+Usage$/i.test(txt)) {
            scanUsageSubmenuReadOnly();
            try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); } catch (_) {}
            setTimeout(openModal, 15);
            return;
          }
        }
        setTimeout(injectMoreButton, 30);
        setTimeout(injectMoreButton, 160);
      }, true);
      collector.subscribe(() => { if (overlayEl) renderModal(); });
      if (collector.onToast) collector.onToast((t) => showToast(t.kind, t.message));

      let rafId = 0;
      const schedule = () => {
        if (rafId) return;
        rafId = global.requestAnimationFrame(() => {
          rafId = 0;
          injectMoreButton();
        });
      };
      const obs = new MutationObserver(schedule);
      obs.observe(document.documentElement || document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-state', 'aria-expanded', 'class']
      });
      injectMoreButton();
    }

    return { start, openModal, closeModal, injectMoreButton };
  }

  global.__AGU_CREATE_UI__ = createUI;
})(typeof window !== 'undefined' ? window : globalThis);
