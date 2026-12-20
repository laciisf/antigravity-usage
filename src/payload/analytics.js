(function (global) {
  'use strict';

  const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  const FIVE_H_MS = 5 * 60 * 60 * 1000;
  const HU_DAYS = ['Vasárnap', 'Hétfő', 'Kedd', 'Szerda', 'Csütörtök', 'Péntek', 'Szombat'];

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatDepletionTime(ts) {
    const d = new Date(ts);
    return `${HU_DAYS[d.getDay()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatDurationShort(ms) {
    if (ms == null || !Number.isFinite(ms)) return '—';
    const clamped = Math.max(0, ms);
    const totalMin = Math.floor(clamped / 60000);
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) return `${days}n ${hours}ó`;
    if (hours > 0) return `${hours}ó ${mins}p`;
    return `${mins}p`;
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
        timeLeftPct: null,
        pacingDelta: null,
        status: 'empty',
        dailyBurnRate: null,
        safeDailyBudget: null,
        depletionLabel: 'Gyűjtés folyamatban',
        depletionTs: null,
        windowStart: now - WEEK_MS,
        windowEnd: now,
        burndown: { actual: [], projection: [] }
      };
    }

    const weeklyPct = typeof latest.weeklyPct === 'number' ? latest.weeklyPct : null;
    const fiveHourPct = typeof latest.fiveHourPct === 'number' ? latest.fiveHourPct : null;
    const weeklyResetAt = latest.weeklyResetAt && latest.weeklyResetAt > now
      ? latest.weeklyResetAt
      : null;
    const fiveHourResetAt = latest.fiveHourResetAt && latest.fiveHourResetAt > now
      ? latest.fiveHourResetAt
      : null;

    const remainingWeekMs = weeklyResetAt ? Math.max(0, weeklyResetAt - now) : null;
    const windowEnd = weeklyResetAt || (now + WEEK_MS);
    const windowStart = windowEnd - WEEK_MS;
    const elapsedWeekMs = Math.max(60000, now - windowStart);

    const timeLeftPct = remainingWeekMs !== null
      ? round1((remainingWeekMs / WEEK_MS) * 100)
      : null;

    let pacingDelta = null;
    let status = 'safe';
    if (weeklyPct !== null && timeLeftPct !== null) {
      pacingDelta = round1(weeklyPct - timeLeftPct);
      if (pacingDelta >= 0) status = 'safe';
      else if (pacingDelta >= -10) status = 'watch';
      else status = 'burn';
    }

    const windowSnaps = poolSnaps.filter((s) => s.ts >= windowStart && typeof s.weeklyPct === 'number');
    let dailyBurnRate = null;

    if (windowSnaps.length >= 2) {
      const first = windowSnaps[0];
      const last = windowSnaps[windowSnaps.length - 1];
      const dtDays = (last.ts - first.ts) / 86400000;
      const drop = first.weeklyPct - last.weeklyPct;
      if (dtDays >= 0.02 && drop > 0) {
        dailyBurnRate = round2(drop / dtDays);
      }
    }
    if (dailyBurnRate === null && weeklyPct !== null && weeklyResetAt) {
      const elapsedDays = elapsedWeekMs / 86400000;
      const used = 100 - weeklyPct;
      if (elapsedDays >= 0.04 && used > 0) {
        dailyBurnRate = round2(used / elapsedDays);
      } else {
        dailyBurnRate = 0;
      }
    }

    const remainingDays = remainingWeekMs !== null ? Math.max(0.05, remainingWeekMs / 86400000) : null;
    const safeDailyBudget = (weeklyPct !== null && remainingDays !== null)
      ? round1(weeklyPct / remainingDays)
      : null;

    let depletionTs = null;
    let depletionLabel = 'Kitart a resetig';
    if (weeklyPct === 0) {
      depletionTs = now;
      depletionLabel = 'Kifogyott';
    } else if (dailyBurnRate && dailyBurnRate > 0 && weeklyPct !== null) {
      const daysUntilZero = weeklyPct / dailyBurnRate;
      const estTs = now + daysUntilZero * 86400000;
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
        const daysLeft = (windowEnd - now) / 86400000;
        const endY = weeklyPct - dailyBurnRate * daysLeft;
        if (endY <= 0) {
          const zeroX = nowX + ((weeklyPct / dailyBurnRate) / 7);
          projection.push({ x: Math.min(1, zeroX), y: 0 });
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
            title: `Elvesző 5ó keret (${key})`,
            message: `Már csak ${data.fiveHourResetIn} van a 5h resetig, de még ${data.fiveHourPct}% szabad. Használj bátran High vagy Orchestrator módot!`
          });
        }
      }
      if (data.timeLeftPct !== null && typeof data.weeklyPct === 'number') {
        if (data.timeLeftPct < 20 && data.weeklyPct > 35) {
          alerts.push({
            type: 'waste',
            title: `Elvesző heti keret (${key})`,
            message: `A hétből már csak ${data.timeLeftPct}% maradt, viszont ${data.weeklyPct}% kvótád szabad. Érdemes nagyobb feladatokra High módot kapcsolni.`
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
            title: 'Pool Balancer javaslat',
            message: `A Gemini kereted alacsony (${g}%), miközben a Claude & GPT kosár ${c}%-on áll. Érdemes átváltani Claude/GPT modellre a resetig.`
          });
        } else if (c < 30 && (g - c) > 30) {
          alerts.push({
            type: 'balancer',
            title: 'Pool Balancer javaslat',
            message: `A Claude & GPT kereted alacsony (${c}%), miközben a Gemini kosár ${g}%-on áll. Érdemes átváltani Gemini modellre a resetig.`
          });
        }
      }
    }

    return alerts;
  }

  function groupBreakdown(events, keyFn) {
    const map = new Map();
    events.forEach((e) => {
      const k = keyFn(e);
      if (!map.has(k)) map.set(k, { name: k, count: 0, totalDelta: 0, attributedCount: 0 });
      const row = map.get(k);
      row.count += 1;
      if (typeof e.attributedDelta === 'number') {
        row.totalDelta += e.attributedDelta;
        row.attributedCount += 1;
      }
    });
    return Array.from(map.values())
      .map((r) => ({
        name: r.name,
        count: r.count,
        totalDelta: round2(r.totalDelta),
        avgDelta: r.attributedCount > 0 ? round2(r.totalDelta / r.attributedCount) : null
      }))
      .sort((a, b) => (b.totalDelta - a.totalDelta) || (b.count - a.count));
  }

  function computeAnalytics(store, nowTs) {
    const now = nowTs || Date.now();
    const snapshots = (store && store.snapshots) || [];
    const events = (store && store.events) || [];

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
      ? round1(highRow.avgDelta / medRow.avgDelta)
      : null;
    const lowVsMedium = (medRow && lowRow && medRow.avgDelta > 0 && lowRow.avgDelta > 0)
      ? round1(lowRow.avgDelta / medRow.avgDelta)
      : null;

    const turboOn = byTurbo.find((r) => r.name === 'Turbo ON');
    const turboOff = byTurbo.find((r) => r.name === 'Turbo OFF');
    const turboOverheadPct = (turboOn && turboOff && turboOff.avgDelta > 0 && turboOn.avgDelta > 0)
      ? Math.round(((turboOn.avgDelta - turboOff.avgDelta) / turboOff.avgDelta) * 100)
      : null;

    const topProjects = groupBreakdown(events, (e) => e.project || 'Default Workspace').slice(0, 5);
    const topConversations = groupBreakdown(events, (e) => e.conversation || 'Untitled').slice(0, 5);

    return {
      generatedAt: now,
      counts: {
        snapshots: snapshots.length,
        events: events.length
      },
      pools: { gemini, claude },
      alerts,
      breakdown: {
        byModel,
        byMode,
        byTurbo,
        multipliers: { highVsMedium, lowVsMedium, turboOverheadPct }
      },
      topProjects,
      topConversations
    };
  }

  function csvEscape(val) {
    const s = val == null ? '' : String(val);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function buildCsvExport(store) {
    const lines = [];
    lines.push('type,timestamp,pool,weekly_pct,five_hour_pct,model,mode,turbo,project,conversation,est_delta_pct');
    ((store && store.snapshots) || []).forEach((s) => {
      lines.push([
        'snapshot',
        new Date(s.ts).toISOString(),
        s.pool,
        s.weeklyPct,
        s.fiveHourPct,
        '', '', '', '', '', ''
      ].map(csvEscape).join(','));
    });
    ((store && store.events) || []).forEach((e) => {
      lines.push([
        'request',
        new Date(e.ts).toISOString(),
        e.pool,
        '', '',
        e.model,
        e.mode,
        e.turbo ? 'true' : 'false',
        e.project,
        e.conversation,
        e.attributedDelta
      ].map(csvEscape).join(','));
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
