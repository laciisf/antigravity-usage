(function (global) {
  'use strict';

  const DAY_MS = 24 * 60 * 60 * 1000;
  const WEEK_MS = 7 * DAY_MS;
  const FIVE_H_MS = 5 * 60 * 60 * 1000;
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const RANGE_MS = { '24h': DAY_MS, '7d': WEEK_MS, '30d': 30 * DAY_MS, all: Infinity };

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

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

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function computePoolReport(pool, snapshots, now) {
    const poolSnaps = snapshots
      .filter((s) => s.pool === pool)
      .sort((a, b) => a.ts - b.ts);

    const latest = poolSnaps.length ? poolSnaps[poolSnaps.length - 1] : null;
    if (!latest) {
      return {
        pool,
        hasData: false,
        weeklyPct: null,
        fiveHourPct: null,
        weeklyResetAt: null,
        fiveHourResetAt: null,
        weeklyResetIn: '—',
        fiveHourResetIn: '—',
        timeLeftPct: null,
        pacingDelta: null,
        status: 'empty',
        dailyBurnRate: null,
        safeDailyBudget: null,
        safeBudgetLabel: '—',
        depletionLabel: 'Collecting data',
        depletionTs: null,
        windowStart: now - WEEK_MS,
        windowEnd: now,
        burndown: { actual: [], projection: [] }
      };
    }

    const weeklyPct = typeof latest.weeklyPct === 'number' ? latest.weeklyPct : null;
    const fiveHourPct = typeof latest.fiveHourPct === 'number' ? latest.fiveHourPct : null;
    const weeklyResetAt = latest.weeklyResetAt && latest.weeklyResetAt > now ? latest.weeklyResetAt : null;
    const fiveHourResetAt = latest.fiveHourResetAt && latest.fiveHourResetAt > now ? latest.fiveHourResetAt : null;

    const remainingWeekMs = weeklyResetAt ? Math.max(0, weeklyResetAt - now) : null;
    const windowEnd = weeklyResetAt || (now + WEEK_MS);
    const windowStart = windowEnd - WEEK_MS;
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
      const first = windowSnaps[0];
      const last = windowSnaps[windowSnaps.length - 1];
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

    const actual = windowSnaps.map((s) => ({
      x: Math.max(0, Math.min(1, (s.ts - windowStart) / WEEK_MS)),
      y: s.weeklyPct,
      ts: s.ts
    }));

    const projection = [];
    if (weeklyPct !== null) {
      const nowX = Math.max(0, Math.min(1, (now - windowStart) / WEEK_MS));
      projection.push({ x: nowX, y: weeklyPct });
      if (dailyBurnRate && dailyBurnRate > 0) {
        const daysLeft = (windowEnd - now) / DAY_MS;
        const endY = weeklyPct - dailyBurnRate * daysLeft;
        if (endY <= 0) {
          projection.push({ x: Math.min(1, nowX + ((weeklyPct / dailyBurnRate) / 7)), y: 0 });
        } else {
          projection.push({ x: 1, y: round1(endY) });
        }
      } else {
        projection.push({ x: 1, y: weeklyPct });
      }
    }

    return {
      pool,
      hasData: true,
      weeklyPct,
      fiveHourPct,
      weeklyResetAt,
      fiveHourResetAt,
      weeklyResetIn: formatDurationShort(remainingWeekMs),
      fiveHourResetIn: formatDurationShort(fiveHourResetAt ? fiveHourResetAt - now : null),
      timeLeftPct,
      pacingDelta,
      status,
      dailyBurnRate,
      safeDailyBudget,
      safeBudgetLabel,
      depletionLabel,
      depletionTs,
      windowStart,
      windowEnd,
      burndown: { actual, projection }
    };
  }

  function computeAlerts(gemini, claude, now) {
    const alerts = [];
    [
      { key: 'Gemini Models', data: gemini },
      { key: 'Claude & GPT', data: claude }
    ].forEach(({ key, data }) => {
      if (!data.hasData) return;
      if (data.fiveHourResetAt && typeof data.fiveHourPct === 'number') {
        const leftPct = ((data.fiveHourResetAt - now) / FIVE_H_MS) * 100;
        if (leftPct > 0 && leftPct < 20 && data.fiveHourPct > 35) {
          alerts.push({
            type: 'waste',
            title: `Unused 5h quota (${key})`,
            message: `Only ${data.fiveHourResetIn} left before the 5h reset with ${data.fiveHourPct}% remaining. Good window for High or Orchestrator runs.`
          });
        }
      }
      if (data.timeLeftPct !== null && typeof data.weeklyPct === 'number') {
        if (data.timeLeftPct < 20 && data.weeklyPct > 35) {
          alerts.push({
            type: 'waste',
            title: `Unused weekly quota (${key})`,
            message: `Only ${data.timeLeftPct}% of the week remains while ${data.weeklyPct}% quota is still free. Consider using High mode for larger tasks.`
          });
        }
      }
    });

    if (gemini.hasData && claude.hasData) {
      const g = gemini.weeklyPct;
      const c = claude.weeklyPct;
      if (typeof g === 'number' && typeof c === 'number') {
        if (g < 30 && (c - g) > 30) {
          alerts.push({
            type: 'balancer',
            title: 'Pool Balancer tip',
            message: `Gemini weekly quota is low (${g}%), while Claude & GPT is at ${c}%. Switching pools can help stretch your limits until reset.`
          });
        } else if (c < 30 && (g - c) > 30) {
          alerts.push({
            type: 'balancer',
            title: 'Pool Balancer tip',
            message: `Claude & GPT weekly quota is low (${c}%), while Gemini is at ${g}%. Switching to Gemini can help balance usage until reset.`
          });
        }
      }
    }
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
      if (typeof e.attributedDelta === 'number') {
        row.totalDelta += e.attributedDelta;
        row.attributedCount += 1;
      }
    });
    return Array.from(map.values())
      .map((r) => ({
        name: r.name,
        count: r.count,
        sharePct: Math.round((r.count / totalCount) * 100),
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

    return Array.from(byProj.entries()).map(([name, list]) => {
      const totalDelta = round2(list.reduce((s, e) => s + (typeof e.attributedDelta === 'number' ? e.attributedDelta : 0), 0));
      const turboCount = list.filter((e) => e.turbo).length;
      const lastTs = list.reduce((m, e) => (e.ts > m ? e.ts : m), 0);
      return {
        name,
        count: list.length,
        totalDelta,
        turboRatePct: list.length ? Math.round((turboCount / list.length) * 100) : 0,
        lastTs,
        models: groupBreakdown(list, (e) => e.model || 'Unknown'),
        modes: groupBreakdown(list, (e) => e.mode || 'Medium'),
        conversations: groupBreakdown(list, (e) => e.conversation || 'Untitled').slice(0, 8)
      };
    }).sort((a, b) => (b.totalDelta - a.totalDelta) || (b.count - a.count));
  }

  function computeActivity(events, now) {
    const hourly = new Array(24).fill(0);
    events.forEach((e) => {
      const h = new Date(e.ts).getHours();
      if (h >= 0 && h < 24) hourly[h] += 1;
    });

    let peakHour = -1;
    let peakCount = 0;
    hourly.forEach((c, h) => {
      if (c > peakCount) { peakCount = c; peakHour = h; }
    });
    const peakHourLabel = peakHour >= 0
      ? `${pad2(peakHour)}:00 – ${pad2((peakHour + 1) % 24)}:00`
      : '—';

    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const last7Days = [];
    for (let i = 6; i >= 0; i--) {
      const start = todayStart.getTime() - i * DAY_MS;
      const end = start + DAY_MS;
      const d = new Date(start);
      const count = events.filter((e) => e.ts >= start && e.ts < end).length;
      last7Days.push({ label: DAYS[d.getDay()], count });
    }

    const recent = events.slice(-40).reverse().map((e) => Object.assign({}, e, { timeLabel: formatTimeShort(e.ts) }));
    return { hourly, peakHourLabel, last7Days, recent };
  }

  function computeAnalytics(store, nowTs, range) {
    const now = nowTs || Date.now();
    const activeRange = range && RANGE_MS[range] ? range : '7d';
    const snapshots = (store && store.snapshots) || [];
    const allEvents = (store && store.events) || [];
    const cutoff = activeRange === 'all' ? 0 : (now - RANGE_MS[activeRange]);
    const events = allEvents.filter((e) => e.ts >= cutoff);

    const gemini = computePoolReport('gemini', snapshots, now);
    const claude = computePoolReport('claude', snapshots, now);
    const alerts = computeAlerts(gemini, claude, now);

    const byModel = groupBreakdown(events, (e) => e.model || 'Unknown');
    const byMode = groupBreakdown(events, (e) => e.mode || 'Medium');
    const byTurbo = groupBreakdown(events, (e) => (e.turbo ? 'Turbo ON' : 'Turbo OFF'));

    const medRow = byMode.find((r) => r.name === 'Medium');
    const highRow = byMode.find((r) => r.name === 'High');
    const lowRow = byMode.find((r) => r.name === 'Low');
    const highVsMedium = (medRow && highRow && medRow.avgDelta > 0 && highRow.avgDelta > 0)
      ? round1(highRow.avgDelta / medRow.avgDelta) : null;
    const lowVsMedium = (medRow && lowRow && medRow.avgDelta > 0 && lowRow.avgDelta > 0)
      ? round1(lowRow.avgDelta / medRow.avgDelta) : null;

    const turboOn = byTurbo.find((r) => r.name === 'Turbo ON');
    const turboOff = byTurbo.find((r) => r.name === 'Turbo OFF');
    const turboOverheadPct = (turboOn && turboOff && turboOff.avgDelta > 0 && turboOn.avgDelta > 0)
      ? Math.round(((turboOn.avgDelta - turboOff.avgDelta) / turboOff.avgDelta) * 100) : null;

    const projectDetails = computeProjectDetails(events);
    const topProjects = projectDetails.slice(0, 8);
    const topConversations = groupBreakdown(events, (e) => e.conversation || 'Untitled').slice(0, 8);
    const activity = computeActivity(events, now);

    return {
      generatedAt: now,
      range: activeRange,
      counts: {
        snapshots: snapshots.length,
        events: events.length,
        totalEvents: allEvents.length
      },
      pools: { gemini, claude },
      alerts,
      breakdown: {
        byModel,
        byMode,
        byTurbo,
        multipliers: { highVsMedium, lowVsMedium, turboOverheadPct }
      },
      projectDetails,
      topProjects,
      topConversations,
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
    buildCsvExport,
    buildJsonExport,
    formatDurationShort,
    formatDepletionTime
  };
})(typeof window !== 'undefined' ? window : globalThis);
