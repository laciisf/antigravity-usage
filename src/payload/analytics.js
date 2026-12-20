(function (global) {
  'use strict';

  const DAY_MS = 24 * 60 * 60 * 1000;
  const WEEK_MS = 7 * DAY_MS;
  const FIVE_H_MS = 5 * 60 * 60 * 1000;
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const RANGE_MS = { '24h': DAY_MS, '7d': WEEK_MS, '30d': 30 * DAY_MS, all: Infinity };
  const MODE_MULT = { Low: 0.65, Medium: 1.0, High: 2.2, XHigh: 3.0 };
  const BASE_PCT_PER_REQ = { gemini: 0.45, claude: 0.9 };

  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function round1(n) { return Math.round(n * 10) / 10; }
  function round2(n) { return Math.round(n * 100) / 100; }

  function formatDepletionTime(ts) {
    const d = new Date(ts);
    return `${DAYS[d.getDay()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatTimeShort(ts) {
    const d = new Date(ts);
    return `${DAYS[d.getDay()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatDurationShort(ms) {
    if (ms == null || !Number.isFinite(ms)) return '—';
    const clamped = Math.max(0, ms);
    const totalMin = Math.floor(clamped / 60000);
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${mins}m`;
    return `${mins}m`;
  }

  function formatCountdownLive(ms) {
    if (ms == null || !Number.isFinite(ms)) return '—';
    const sec = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (d > 0) return `${d}d ${pad2(h)}h ${pad2(m)}m`;
    if (h > 0) return `${h}h ${pad2(m)}m ${pad2(s)}s`;
    return `${pad2(m)}m ${pad2(s)}s`;
  }

  function computePoolReport(pool, snapshots, resets, now) {
    const poolSnaps = snapshots.filter((s) => s.pool === pool).sort((a, b) => a.ts - b.ts);
    const latest = poolSnaps.length ? poolSnaps[poolSnaps.length - 1] : null;
    if (!latest) {
      return {
        pool, hasData: false, weeklyPct: null, fiveHourPct: null,
        weeklyResetAt: null, fiveHourResetAt: null, weeklyResetIn: '—', fiveHourResetIn: '—',
        timeLeftPct: null, pacingDelta: null, status: 'empty',
        dailyBurnRate: null, safeDailyBudget: null, safeBudgetLabel: '—',
        depletionLabel: 'Collecting data', depletionTs: null,
        windowStart: now - WEEK_MS, windowEnd: now, burndown: { actual: [], projection: [] }
      };
    }

    const weeklyPct = typeof latest.weeklyPct === 'number' ? latest.weeklyPct : null;
    const fiveHourPct = typeof latest.fiveHourPct === 'number' ? latest.fiveHourPct : null;
    const weeklyResetAt = latest.weeklyResetAt && latest.weeklyResetAt > now ? latest.weeklyResetAt : null;
    const fiveHourResetAt = latest.fiveHourResetAt && latest.fiveHourResetAt > now ? latest.fiveHourResetAt : null;

    const lastWeeklyReset = (resets || [])
      .filter((r) => r.pool === pool && r.window === 'weekly')
      .reduce((m, r) => (r.ts > m ? r.ts : m), 0);

    const remainingWeekMs = weeklyResetAt ? Math.max(0, weeklyResetAt - now) : null;
    const windowEnd = weeklyResetAt || (now + WEEK_MS);
    const windowStart = Math.max(windowEnd - WEEK_MS, lastWeeklyReset);
    const elapsedWeekMs = Math.max(60000, now - windowStart);
    const timeLeftPct = remainingWeekMs !== null ? round1((remainingWeekMs / WEEK_MS) * 100) : null;

    let pacingDelta = null;
    let status = 'safe';
    if (weeklyPct !== null && timeLeftPct !== null) {
      pacingDelta = round1(weeklyPct - timeLeftPct);
      if (pacingDelta >= 0) status = 'safe';
      else if (pacingDelta >= -10) status = 'watch';
      else status = 'burn';
    } else if (weeklyPct !== null) {
      status = weeklyPct >= 30 ? 'safe' : (weeklyPct >= 15 ? 'watch' : 'burn');
    }

    const windowSnaps = poolSnaps.filter((s) => s.ts >= windowStart && typeof s.weeklyPct === 'number');
    let dailyBurnRate = null;
    if (windowSnaps.length >= 2) {
      const first = windowSnaps[0], last = windowSnaps[windowSnaps.length - 1];
      const dtDays = (last.ts - first.ts) / DAY_MS;
      const drop = first.weeklyPct - last.weeklyPct;
      if (dtDays >= 0.02 && drop > 0) dailyBurnRate = round2(drop / dtDays);
    }
    if (dailyBurnRate === null && weeklyPct !== null && weeklyResetAt) {
      const elapsedDays = elapsedWeekMs / DAY_MS;
      const used = 100 - weeklyPct;
      dailyBurnRate = (elapsedDays >= 0.04 && used > 0) ? round2(used / elapsedDays) : 0;
    }

    const remainingDays = remainingWeekMs !== null ? remainingWeekMs / DAY_MS : null;
    let safeDailyBudget = null;
    let safeBudgetLabel = '—';
    if (weeklyPct !== null && remainingDays !== null) {
      if (remainingDays < 1) {
        safeDailyBudget = weeklyPct;
        safeBudgetLabel = `${weeklyPct}% left today`;
      } else {
        safeDailyBudget = round1(Math.min(weeklyPct, weeklyPct / remainingDays));
        safeBudgetLabel = `${safeDailyBudget}% / day`;
      }
    }

    let depletionTs = null;
    let depletionLabel = 'Lasts until reset';
    if (weeklyPct === 0) {
      depletionTs = now;
      depletionLabel = 'Depleted';
    } else if (dailyBurnRate && dailyBurnRate > 0 && weeklyPct !== null) {
      const estTs = now + (weeklyPct / dailyBurnRate) * DAY_MS;
      if (!weeklyResetAt || estTs < weeklyResetAt) {
        depletionTs = estTs;
        depletionLabel = formatDepletionTime(estTs);
      }
    }

    const spanMs = Math.max(60000, windowEnd - windowStart);
    const actual = windowSnaps.map((s) => ({
      x: Math.max(0, Math.min(1, (s.ts - windowStart) / spanMs)),
      y: s.weeklyPct,
      ts: s.ts
    }));

    const projection = [];
    if (weeklyPct !== null) {
      const nowX = Math.max(0, Math.min(1, (now - windowStart) / spanMs));
      projection.push({ x: nowX, y: weeklyPct });
      if (dailyBurnRate && dailyBurnRate > 0) {
        const daysLeft = (windowEnd - now) / DAY_MS;
        const endY = weeklyPct - dailyBurnRate * daysLeft;
        if (endY <= 0) projection.push({ x: Math.min(1, nowX + ((weeklyPct / dailyBurnRate) / (spanMs / DAY_MS))), y: 0 });
        else projection.push({ x: 1, y: round1(endY) });
      } else {
        projection.push({ x: 1, y: weeklyPct });
      }
    }

    return {
      pool, hasData: true, weeklyPct, fiveHourPct, weeklyResetAt, fiveHourResetAt,
      weeklyResetIn: formatDurationShort(remainingWeekMs),
      fiveHourResetIn: formatDurationShort(fiveHourResetAt ? fiveHourResetAt - now : null),
      timeLeftPct, pacingDelta, status, dailyBurnRate, safeDailyBudget, safeBudgetLabel,
      depletionLabel, depletionTs, windowStart, windowEnd, burndown: { actual, projection }
    };
  }

  function computeAlerts(gemini, claude, now) {
    const alerts = [];
    [{ key: 'Gemini Models', data: gemini }, { key: 'Claude & GPT', data: claude }].forEach(({ key, data }) => {
      if (!data.hasData) return;
      if (data.fiveHourResetAt && typeof data.fiveHourPct === 'number') {
        const leftPct = ((data.fiveHourResetAt - now) / FIVE_H_MS) * 100;
        if (leftPct > 0 && leftPct < 20 && data.fiveHourPct > 35) {
          alerts.push({
            type: 'waste',
            title: `Unused 5h quota (${key})`,
            message: `Only ${data.fiveHourResetIn} left before the 5h reset with ${data.fiveHourPct}% remaining.`
          });
        }
      }
      if (data.timeLeftPct !== null && typeof data.weeklyPct === 'number') {
        if (data.timeLeftPct < 20 && data.weeklyPct > 35) {
          alerts.push({
            type: 'waste',
            title: `Unused weekly quota (${key})`,
            message: `Only ${data.timeLeftPct}% of the week remains while ${data.weeklyPct}% quota is still free.`
          });
        }
      }
    });
    return alerts;
  }

  function groupBreakdown(events, keyFn) {
    const map = new Map();
    const totalCount = events.length || 1;
    events.forEach((e) => {
      const k = keyFn(e);
      if (!map.has(k)) map.set(k, { name: k, count: 0, totalDelta: 0, attributedCount: 0, lastTs: 0 });
      const row = map.get(k);
      row.count += 1;
      if (e.ts > row.lastTs) row.lastTs = e.ts;
      if (typeof e.attributedDelta === 'number') { row.totalDelta += e.attributedDelta; row.attributedCount += 1; }
    });
    return Array.from(map.values())
      .map((r) => ({
        name: r.name, count: r.count, sharePct: Math.round((r.count / totalCount) * 100),
        totalDelta: round2(r.totalDelta),
        avgDelta: r.attributedCount > 0 ? round2(r.totalDelta / r.attributedCount) : null,
        lastTs: r.lastTs
      }))
      .sort((a, b) => (b.totalDelta - a.totalDelta) || (b.count - a.count));
  }

  function computeProjectDetails(events) {
    const byProj = new Map();
    events.forEach((e) => {
      const name = e.project || 'Default Workspace';
      if (!byProj.has(name)) byProj.set(name, []);
      byProj.get(name).push(e);
    });
    return Array.from(byProj.entries()).map(([name, list]) => ({
      name,
      count: list.length,
      totalDelta: round2(list.reduce((s, e) => s + (typeof e.attributedDelta === 'number' ? e.attributedDelta : 0), 0)),
      turboRatePct: list.length ? Math.round((list.filter((e) => e.turbo).length / list.length) * 100) : 0,
      lastTs: list.reduce((m, e) => (e.ts > m ? e.ts : m), 0),
      models: groupBreakdown(list, (e) => e.model || 'Unknown'),
      modes: groupBreakdown(list, (e) => e.mode || 'Medium'),
      conversations: groupBreakdown(list, (e) => e.conversation || 'Untitled').slice(0, 8)
    })).sort((a, b) => (b.totalDelta - a.totalDelta) || (b.count - a.count));
  }

  function computeActivity(events, now) {
    const hourly = new Array(24).fill(0);
    events.forEach((e) => { const h = new Date(e.ts).getHours(); if (h >= 0 && h < 24) hourly[h] += 1; });
    let peakHour = -1, peakCount = 0;
    hourly.forEach((c, h) => { if (c > peakCount) { peakCount = c; peakHour = h; } });
    const peakHourLabel = peakHour >= 0 ? `${pad2(peakHour)}:00 – ${pad2((peakHour + 1) % 24)}:00` : '—';

    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const last7Days = [];
    for (let i = 6; i >= 0; i--) {
      const start = todayStart.getTime() - i * DAY_MS;
      const d = new Date(start);
      last7Days.push({ label: DAYS[d.getDay()], count: events.filter((e) => e.ts >= start && e.ts < start + DAY_MS).length });
    }
    const recent = events.slice(-40).reverse().map((e) => Object.assign({}, e, { timeLabel: formatTimeShort(e.ts) }));
    return { hourly, peakHourLabel, last7Days, recent };
  }

  function computeTodayBurn(snapshots, events, now) {
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const sod = startOfDay.getTime();
    const todayEvents = events.filter((e) => e.ts >= sod);
    const attrSum = todayEvents.reduce((s, e) => s + (typeof e.attributedDelta === 'number' ? e.attributedDelta : 0), 0);

    let snapDrop = 0;
    ['gemini', 'claude'].forEach((pool) => {
      const ps = snapshots.filter((s) => s.pool === pool && s.ts >= sod && typeof s.weeklyPct === 'number').sort((a, b) => a.ts - b.ts);
      for (let i = 1; i < ps.length; i++) {
        const diff = ps[i - 1].weeklyPct - ps[i].weeklyPct;
        if (diff > 0) snapDrop += diff;
      }
    });
    return {
      todayRequests: todayEvents.length,
      todayUsedPct: round1(Math.max(attrSum, snapDrop))
    };
  }

  function computeSessionsAndResets(allEvents, resets) {
    const sorted = allEvents.slice().sort((a, b) => a.ts - b.ts);
    const daySet = new Set();
    const weekdayCounts = new Array(7).fill(0);
    let sessionCount = sorted.length ? 1 : 0;
    for (let i = 0; i < sorted.length; i++) {
      const d = new Date(sorted[i].ts);
      daySet.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
      weekdayCounts[d.getDay()] += 1;
      if (i > 0 && (sorted[i].ts - sorted[i - 1].ts) > 30 * 60000) sessionCount += 1;
    }
    let bestDayIdx = -1, bestDayVal = 0;
    weekdayCounts.forEach((v, i) => { if (v > bestDayVal) { bestDayVal = v; bestDayIdx = i; } });

    const highOrTurbo = sorted.filter((e) => e.mode === 'High' || e.mode === 'XHigh' || e.turbo).length;
    return {
      activeDays: daySet.size,
      sessionCount,
      avgReqsPerSession: sessionCount ? round1(sorted.length / sessionCount) : 0,
      busiestWeekday: bestDayIdx >= 0 ? DAYS[bestDayIdx] : '—',
      heavyUsagePct: sorted.length ? Math.round((highOrTurbo / sorted.length) * 100) : 0,
      resets: (resets || []).slice(-30).reverse().map((r) => Object.assign({}, r, { timeLabel: formatTimeShort(r.ts) }))
    };
  }

  function estimateRemainingPrompts(store, pool, model, mode, turbo) {
    const events = (store && store.events) || [];
    const snapshots = (store && store.snapshots) || [];
    const latest = snapshots.filter((s) => s.pool === pool).sort((a, b) => b.ts - a.ts)[0];
    const matching = events.filter((e) => e.pool === pool && e.model === model && e.mode === mode && Boolean(e.turbo) === Boolean(turbo) && typeof e.attributedDelta === 'number' && e.attributedDelta > 0);
    let pctPerReq = null;
    let calibrated = false;
    if (matching.length >= 2) {
      pctPerReq = round2(matching.reduce((s, e) => s + e.attributedDelta, 0) / matching.length);
      calibrated = true;
    } else {
      const base = BASE_PCT_PER_REQ[pool] || 0.5;
      const mult = (MODE_MULT[mode] || 1.0) * (turbo ? 1.35 : 1.0);
      pctPerReq = round2(base * mult);
    }
    const weeklyLeft = latest && typeof latest.weeklyPct === 'number' ? latest.weeklyPct : null;
    const fiveLeft = latest && typeof latest.fiveHourPct === 'number' ? latest.fiveHourPct : null;
    return {
      calibrated,
      pctPerReq,
      weeklyPrompts: weeklyLeft !== null ? Math.floor(weeklyLeft / pctPerReq) : null,
      fiveHourPrompts: fiveLeft !== null ? Math.floor(fiveLeft / (pctPerReq * 1.4)) : null
    };
  }

  function computeAnalytics(store, nowTs, range) {
    const now = nowTs || Date.now();
    const activeRange = range && RANGE_MS[range] ? range : '7d';
    const snapshots = (store && store.snapshots) || [];
    const allEvents = (store && store.events) || [];
    const resets = (store && store.resets) || [];
    const prefs = Object.assign({ dailyCapPct: 15, lowWarnPct: 20, toastsEnabled: true }, (store && store.prefs) || {});
    const cutoff = activeRange === 'all' ? 0 : (now - RANGE_MS[activeRange]);
    const events = allEvents.filter((e) => e.ts >= cutoff);

    const gemini = computePoolReport('gemini', snapshots, resets, now);
    const claude = computePoolReport('claude', snapshots, resets, now);
    const alerts = computeAlerts(gemini, claude, now);

    const byModel = groupBreakdown(events, (e) => e.model || 'Unknown');
    const byMode = groupBreakdown(events, (e) => e.mode || 'Medium');
    const byTurbo = groupBreakdown(events, (e) => (e.turbo ? 'Turbo ON' : 'Turbo OFF'));

    const medRow = byMode.find((r) => r.name === 'Medium');
    const highRow = byMode.find((r) => r.name === 'High');
    const lowRow = byMode.find((r) => r.name === 'Low');
    const highVsMedium = (medRow && highRow && medRow.avgDelta > 0 && highRow.avgDelta > 0) ? round1(highRow.avgDelta / medRow.avgDelta) : null;
    const lowVsMedium = (medRow && lowRow && medRow.avgDelta > 0 && lowRow.avgDelta > 0) ? round1(lowRow.avgDelta / medRow.avgDelta) : null;

    const turboOn = byTurbo.find((r) => r.name === 'Turbo ON');
    const turboOff = byTurbo.find((r) => r.name === 'Turbo OFF');
    const turboOverheadPct = (turboOn && turboOff && turboOff.avgDelta > 0 && turboOn.avgDelta > 0)
      ? Math.round(((turboOn.avgDelta - turboOff.avgDelta) / turboOff.avgDelta) * 100) : null;

    const projectDetails = computeProjectDetails(events);
    const activity = computeActivity(events, now);
    const today = computeTodayBurn(snapshots, allEvents, now);
    const sessions = computeSessionsAndResets(allEvents, resets);

    return {
      generatedAt: now,
      range: activeRange,
      prefs,
      today,
      sessions,
      counts: { snapshots: snapshots.length, events: events.length, totalEvents: allEvents.length, resets: resets.length },
      pools: { gemini, claude },
      alerts,
      breakdown: { byModel, byMode, byTurbo, multipliers: { highVsMedium, lowVsMedium, turboOverheadPct } },
      projectDetails,
      topProjects: projectDetails.slice(0, 8),
      topConversations: groupBreakdown(events, (e) => e.conversation || 'Untitled').slice(0, 8),
      activity
    };
  }

  function csvEscape(val) {
    const s = val == null ? '' : String(val);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function buildCsvExport(store) {
    const lines = ['type,timestamp,pool,weekly_pct,five_hour_pct,model,mode,turbo,project,conversation,est_delta_pct'];
    ((store && store.snapshots) || []).forEach((s) => {
      lines.push(['snapshot', new Date(s.ts).toISOString(), s.pool, s.weeklyPct, s.fiveHourPct, '', '', '', '', '', ''].map(csvEscape).join(','));
    });
    ((store && store.events) || []).forEach((e) => {
      lines.push(['request', new Date(e.ts).toISOString(), e.pool, '', '', e.model, e.mode, e.turbo ? 'true' : 'false', e.project, e.conversation, e.attributedDelta].map(csvEscape).join(','));
    });
    return lines.join('\r\n');
  }

  function buildJsonExport(store, report) {
    return JSON.stringify({ exportedAt: new Date().toISOString(), report, raw: store }, null, 2);
  }

  global.__AGU_ANALYTICS__ = {
    computeAnalytics,
    estimateRemainingPrompts,
    buildCsvExport,
    buildJsonExport,
    formatDurationShort,
    formatCountdownLive,
    formatDepletionTime
  };
})(typeof window !== 'undefined' ? window : globalThis);
