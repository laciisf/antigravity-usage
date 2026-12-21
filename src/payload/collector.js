(function (global) {
  'use strict';

  const STORAGE_KEY = 'agu_store_v1';
  const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
  const MAX_EVENTS = 8000;
  const MAX_SNAPSHOTS = 4000;
  const MAX_RESETS = 200;

  const MODEL_PATTERNS = [
    /Orchestrator(?:\s+(?:Gemini\s+)?(?:Neon|Carbon)(?:\s+(?:Low|Medium|High|XHigh))?|\s*\((?:Neon|Carbon)\))?/i,
    /Gemini\s+Neon(?:\s*\((?:Low|Medium|High|XHigh)\)|\s+(?:Low|Medium|High|XHigh))?/i,
    /Gemini\s+Carbon(?:\s*\((?:Low|Medium|High|XHigh)\)|\s+(?:Low|Medium|High|XHigh))?/i,
    /Gemini\s+Helium(?:\s*\((?:Low|Medium|High|XHigh)\)|\s+(?:Low|Medium|High|XHigh))?/i,
    /Gemini\s+Hydrogen(?:\s*\((?:Low|Medium|High|XHigh)\)|\s+(?:Low|Medium|High|XHigh))?/i,
    /Gemini\s+\d+(?:\.\d+)?\s*(?:Pro|Flash|Ultra|Lite)?/i,
    /Claude\s+(?:Opus|Sonnet|Haiku)\s+\d+(?:\.\d+)?(?:\s+(?:Low|Medium|High|XHigh))?/i,
    /GPT[-\s]?\d+(?:\.\d+)?(?:\s*(?:o|mini|turbo|pro|codex))?/i,
    /\bo[134](?:-mini|-pro)?\b/i
  ];

  const MODE_WEIGHTS = { Low: 0.65, Medium: 1.0, High: 2.2, XHigh: 3.0 };

  function defaultPrefs() {
    return {
      dailyCapPct: 15,
      lowWarnPct: 20,
      toastsEnabled: true
    };
  }

  function defaultStore() {
    return {
      version: 2,
      snapshots: [],
      events: [],
      resets: [],
      prefs: defaultPrefs(),
      lastContext: {
        model: 'Unknown',
        mode: 'Medium',
        turbo: false,
        project: 'Default Workspace',
        conversation: 'Untitled'
      }
    };
  }

  function loadStore() {
    let raw = null;
    try {
      if (typeof global.__AGU_INITIAL_DATA__ === 'string' && global.__AGU_INITIAL_DATA__.trim()) {
        raw = global.__AGU_INITIAL_DATA__;
      }
    } catch (_) {}
    if (!raw) {
      try { raw = global.localStorage.getItem(STORAGE_KEY); } catch (_) {}
    }
    try {
      if (!raw) return defaultStore();
      const parsed = JSON.parse(raw);
      return {
        version: 2,
        snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
        events: Array.isArray(parsed.events) ? parsed.events : [],
        resets: Array.isArray(parsed.resets) ? parsed.resets : [],
        prefs: Object.assign(defaultPrefs(), parsed.prefs || {}),
        lastContext: Object.assign(defaultStore().lastContext, parsed.lastContext || {})
      };
    } catch (_) {
      return defaultStore();
    }
  }

  function pruneStore(store) {
    const cutoff = Date.now() - MAX_AGE_MS;
    store.snapshots = store.snapshots.filter((s) => s && s.ts >= cutoff).slice(-MAX_SNAPSHOTS);
    store.events = store.events.filter((e) => e && e.ts >= cutoff).slice(-MAX_EVENTS);
    store.resets = store.resets.filter((r) => r && r.ts >= cutoff).slice(-MAX_RESETS);
    return store;
  }

  function saveStore(store) {
    pruneStore(store);
    let serialized = '';
    try {
      serialized = JSON.stringify(store);
    } catch (_) {
      store.snapshots = store.snapshots.slice(-1000);
      store.events = store.events.slice(-2000);
      store.resets = store.resets.slice(-100);
      try { serialized = JSON.stringify(store); } catch (_) { return; }
    }
    global.__AGU_PENDING_SAVE__ = serialized;
    try {
      global.localStorage.setItem(STORAGE_KEY, serialized);
    } catch (_) {}
  }

  function parseDurationMs(text) {
    if (!text || typeof text !== 'string') return null;
    if (/^\d{4}-\d{2}-\d{2}T/.test(text.trim())) {
      const t = Date.parse(text.trim());
      return Number.isFinite(t) ? Math.max(0, t - Date.now()) : null;
    }
    let total = 0;
    let matched = false;
    const re = /(\d+)\s*(d|day|days|h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs)/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      matched = true;
      const val = parseInt(m[1], 10);
      const unit = m[2].toLowerCase()[0];
      if (unit === 'd') total += val * 86400000;
      else if (unit === 'h') total += val * 3600000;
      else if (unit === 'm') total += val * 60000;
      else if (unit === 's') total += val * 1000;
    }
    return matched ? total : null;
  }

  function inferPool(modelName) {
    const s = String(modelName || '').toLowerCase();
    if (/claude|gpt|openai|anthropic|\bo[134]\b/.test(s)) return 'claude';
    return 'gemini';
  }

  function formatMode(raw) {
    if (!raw) return null;
    const low = String(raw).toLowerCase();
    if (low === 'xhigh') return 'XHigh';
    if (low === 'high') return 'High';
    if (low === 'medium') return 'Medium';
    if (low === 'low') return 'Low';
    return null;
  }

  function normalizeModelAndMode(rawModel, explicitMode) {
    let model = (rawModel || '').replace(/\s+/g, ' ').trim();
    let mode = formatMode(explicitMode);
    const paren = model.match(/\((Low|Medium|High|XHigh)\)/i);
    if (paren) {
      mode = mode || formatMode(paren[1]);
      model = model.replace(paren[0], '').trim();
    } else {
      const trailing = model.match(/\s+(Low|Medium|High|XHigh)$/i);
      if (trailing) {
        mode = mode || formatMode(trailing[1]);
        model = model.replace(trailing[0], '').trim();
      }
    }
    if (!model) model = 'Unknown';
    if (!mode) mode = 'Medium';
    return { model, mode };
  }

  function createCollector() {
    let store = pruneStore(loadStore());
    const listeners = new Set();
    const toastListeners = new Set();
    let lastEventSig = '';
    let lastEventTs = 0;

    function notify() {
      listeners.forEach((fn) => { try { fn(store); } catch (_) {} });
    }

    function emitToast(kind, message) {
      if (!store.prefs || !store.prefs.toastsEnabled) return;
      toastListeners.forEach((fn) => { try { fn({ kind, message }); } catch (_) {} });
    }

    function clampPct(v) {
      return Math.max(0, Math.min(100, Math.round(v * 10) / 10));
    }

    function findLastSnapshot(pool) {
      for (let i = store.snapshots.length - 1; i >= 0; i--) {
        if (store.snapshots[i].pool === pool) return store.snapshots[i];
      }
      return null;
    }

    function detectAndRecordResets(pool, prevSnap, nextSnap) {
      if (!prevSnap || !nextSnap) return { weeklyReset: false, fiveHourReset: false };
      const now = nextSnap.ts;
      const hadRecentGen = store.events.some((e) => e.pool === pool && (now - e.ts) <= 180000);
      let weeklyReset = false;
      let fiveHourReset = false;

      const weeklyJumped = typeof prevSnap.weeklyPct === 'number' && typeof nextSnap.weeklyPct === 'number' &&
        (nextSnap.weeklyPct - prevSnap.weeklyPct) >= 10;
      const weeklyDeadlinePassed = prevSnap.weeklyResetAt && prevSnap.weeklyResetAt <= now &&
        typeof nextSnap.weeklyPct === 'number' && nextSnap.weeklyPct >= prevSnap.weeklyPct;

      if (weeklyJumped || weeklyDeadlinePassed) {
        weeklyReset = true;
        store.resets.push({
          ts: now,
          pool,
          window: 'weekly',
          fromPct: prevSnap.weeklyPct,
          toPct: nextSnap.weeklyPct,
          duringGeneration: hadRecentGen
        });
        emitToast('reset', `${pool === 'claude' ? 'Claude & GPT' : 'Gemini'} weekly quota reset (${prevSnap.weeklyPct}% → ${nextSnap.weeklyPct}%)${hadRecentGen ? ' during generation' : ''}.`);
      }

      const fiveJumped = typeof prevSnap.fiveHourPct === 'number' && typeof nextSnap.fiveHourPct === 'number' &&
        (nextSnap.fiveHourPct - prevSnap.fiveHourPct) >= 15;
      const fiveDeadlinePassed = prevSnap.fiveHourResetAt && prevSnap.fiveHourResetAt <= now &&
        typeof nextSnap.fiveHourPct === 'number' && nextSnap.fiveHourPct >= prevSnap.fiveHourPct;

      if (fiveJumped || fiveDeadlinePassed) {
        fiveHourReset = true;
        store.resets.push({
          ts: now,
          pool,
          window: '5h',
          fromPct: prevSnap.fiveHourPct,
          toPct: nextSnap.fiveHourPct,
          duringGeneration: hadRecentGen
        });
        if (!weeklyReset) {
          emitToast('reset', `${pool === 'claude' ? 'Claude & GPT' : 'Gemini'} 5h limit reset (${prevSnap.fiveHourPct}% → ${nextSnap.fiveHourPct}%).`);
        }
      }

      return { weeklyReset, fiveHourReset };
    }

    function attributeDelta(pool, prevSnap, nextSnap, weeklyReset) {
      if (!prevSnap || !nextSnap) return;
      if (typeof nextSnap.weeklyPct !== 'number') return;

      let delta = 0;
      if (weeklyReset) {
        // Mid-generation reset: attribute only post-reset consumption from 100%
        delta = 100 - nextSnap.weeklyPct;
      } else if (typeof prevSnap.weeklyPct === 'number') {
        delta = prevSnap.weeklyPct - nextSnap.weeklyPct;
      }
      if (delta <= 0 || delta > 60) return;

      const windowEvents = store.events.filter(
        (e) => e.pool === pool && e.ts >= prevSnap.ts && e.ts <= nextSnap.ts && e.attributedDelta == null
      );
      if (!windowEvents.length) return;

      const weights = windowEvents.map((e) => (MODE_WEIGHTS[e.mode] || 1.0) * (e.turbo ? 1.35 : 1.0));
      const sumW = weights.reduce((a, b) => a + b, 0) || 1;
      windowEvents.forEach((e, i) => {
        e.attributedDelta = Number(((delta * weights[i]) / sumW).toFixed(4));
      });
    }

    function recordSnapshot(snap) {
      if (!snap || !snap.pool) return false;
      const now = snap.ts || Date.now();
      const pool = snap.pool === 'claude' ? 'claude' : 'gemini';
      const weeklyPct = typeof snap.weeklyPct === 'number' ? clampPct(snap.weeklyPct) : null;
      const fiveHourPct = typeof snap.fiveHourPct === 'number' ? clampPct(snap.fiveHourPct) : null;
      if (weeklyPct === null && fiveHourPct === null) return false;

      const prevForPool = findLastSnapshot(pool);
      const isDup = prevForPool &&
        prevForPool.weeklyPct === weeklyPct &&
        prevForPool.fiveHourPct === fiveHourPct &&
        (now - prevForPool.ts) < 60000;

      if (isDup) {
        if (snap.weeklyResetAt && snap.weeklyResetAt > now) prevForPool.weeklyResetAt = snap.weeklyResetAt;
        if (snap.fiveHourResetAt && snap.fiveHourResetAt > now) prevForPool.fiveHourResetAt = snap.fiveHourResetAt;
        saveStore(store);
        return false;
      }

      const prevWeeklyValid = prevForPool && prevForPool.weeklyResetAt && prevForPool.weeklyResetAt > now ? prevForPool.weeklyResetAt : null;
      const prevFiveValid = prevForPool && prevForPool.fiveHourResetAt && prevForPool.fiveHourResetAt > now ? prevForPool.fiveHourResetAt : null;

      const entry = {
        ts: now,
        pool,
        weeklyPct,
        fiveHourPct,
        weeklyResetAt: (snap.weeklyResetAt && snap.weeklyResetAt > now) ? snap.weeklyResetAt : prevWeeklyValid,
        fiveHourResetAt: (snap.fiveHourResetAt && snap.fiveHourResetAt > now) ? snap.fiveHourResetAt : prevFiveValid,
        source: snap.source || 'dom'
      };

      const { weeklyReset } = detectAndRecordResets(pool, prevForPool, entry);
      if (weeklyReset && (!snap.weeklyResetAt || snap.weeklyResetAt <= now)) {
        entry.weeklyResetAt = null;
      }

      store.snapshots.push(entry);
      attributeDelta(pool, prevForPool, entry, weeklyReset);

      const warnPct = (store.prefs && store.prefs.lowWarnPct) || 20;
      if (!weeklyReset && prevForPool && typeof prevForPool.weeklyPct === 'number' && typeof entry.weeklyPct === 'number') {
        if (prevForPool.weeklyPct > warnPct && entry.weeklyPct <= warnPct) {
          emitToast('warn', `${pool === 'claude' ? 'Claude & GPT' : 'Gemini'} weekly quota dropped to ${entry.weeklyPct}%.`);
        }
      }

      saveStore(store);
      notify();
      return true;
    }

    function readDomContext() {
      const ctx = Object.assign({}, store.lastContext);
      try {
        const buttons = document.querySelectorAll('button, [role="button"], [role="combobox"]');
        for (let i = 0; i < buttons.length; i++) {
          const el = buttons[i];
          if (el.closest('.agu-overlay')) continue;
          const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!txt || txt.length > 70) continue;
          for (let p = 0; p < MODEL_PATTERNS.length; p++) {
            const m = txt.match(MODEL_PATTERNS[p]);
            if (m) {
              const norm = normalizeModelAndMode(m[0], null);
              ctx.model = norm.model;
              if (/(Low|Medium|High|XHigh)/i.test(m[0])) ctx.mode = norm.mode;
              break;
            }
          }
          if (/^(Low|Medium|High|XHigh)$/i.test(txt)) ctx.mode = formatMode(txt) || ctx.mode;
          if (/\bTurbo\b/i.test(txt)) {
            const pressed = el.getAttribute('aria-pressed') === 'true' ||
              el.getAttribute('aria-checked') === 'true' ||
              el.getAttribute('data-state') === 'checked' ||
              el.getAttribute('data-state') === 'on' ||
              /active|enabled|checked|selected/i.test(el.className || '');
            ctx.turbo = Boolean(pressed);
          }
        }
        const activeNav = document.querySelector('aside [aria-current="page"], nav [aria-current="page"], [data-active="true"], [aria-selected="true"]');
        if (activeNav && !activeNav.closest('.agu-overlay')) {
          const title = (activeNav.innerText || activeNav.textContent || '').split('\n')[0].trim();
          if (title && title.length > 1 && title.length < 120) ctx.conversation = title;
        }
        const headerEl = document.querySelector('header, [role="banner"], [class*="titlebar"], [class*="workspace"]');
        if (headerEl) {
          const parts = (headerEl.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
          const proj = parts.find((p) => p.length > 1 && p.length < 60 && !/^(Antigravity|Settings|Usage|View Usage|Review)$/i.test(p));
          if (proj) ctx.project = proj;
        }
        if (document.title && document.title !== 'Antigravity' && ctx.conversation === 'Untitled') {
          ctx.conversation = document.title.replace(/\s*[-–—]\s*Antigravity$/i, '').trim() || ctx.conversation;
        }
      } catch (_) {}
      store.lastContext = ctx;
      return ctx;
    }

    function recordEvent(partial) {
      const ctx = readDomContext();
      const norm = normalizeModelAndMode(partial.model || ctx.model, partial.mode || ctx.mode);
      const now = partial.ts || Date.now();
      const project = (partial.project || ctx.project || 'Default Workspace').trim();
      const conversation = (partial.conversation || ctx.conversation || 'Untitled').trim();
      const turbo = typeof partial.turbo === 'boolean' ? partial.turbo : Boolean(ctx.turbo);
      const sig = `${norm.model}|${norm.mode}|${turbo}|${conversation}`;
      if (sig === lastEventSig && (now - lastEventTs) < 1500) return false;
      lastEventSig = sig;
      lastEventTs = now;

      store.events.push({ ts: now, pool: inferPool(norm.model), model: norm.model, mode: norm.mode, turbo, project, conversation, attributedDelta: null });
      saveStore(store);
      notify();
      return true;
    }

    function parsePoolBlock(block, pool, now) {
      const weeklyMatch = block.match(/Weekly\s+limit[\s\S]{0,90}?(\d+(?:\.\d+)?)\s*%/i);
      const fiveMatch = block.match(/5\s*h(?:our)?\s+limit[\s\S]{0,90}?(\d+(?:\.\d+)?)\s*%/i);
      const weeklyResetMatch = block.match(/Weekly\s+limit[\s\S]{0,120}?Resets?\s+in\s+([^\n]+)/i);
      const fiveResetMatch = block.match(/5\s*h(?:our)?\s+limit[\s\S]{0,120}?Resets?\s+in\s+([^\n]+)/i);
      const weeklyPct = weeklyMatch ? parseFloat(weeklyMatch[1]) : null;
      const fiveHourPct = fiveMatch ? parseFloat(fiveMatch[1]) : null;
      const weeklyMs = weeklyResetMatch ? parseDurationMs(weeklyResetMatch[1]) : null;
      const fiveMs = fiveResetMatch ? parseDurationMs(fiveResetMatch[1]) : null;
      if (weeklyPct === null && fiveHourPct === null) return null;
      return { ts: now, pool, weeklyPct, fiveHourPct, weeklyResetAt: weeklyMs !== null ? now + weeklyMs : null, fiveHourResetAt: fiveMs !== null ? now + fiveMs : null, source: 'dom' };
    }

    function parseUsagePopupText(text) {
      if (!text || (!/Weekly\s+limit/i.test(text) && !/5h\s+limit/i.test(text))) return [];
      const found = [];
      const now = Date.now();
      const gMatch = text.match(/Gemini\s+Models([\s\S]*?)(?=Claude\s+and\s+GPT|Google\s+AI|$)/i);
      const cMatch = text.match(/Claude\s+and\s+GPT(?:\s+models)?([\s\S]*?)(?=Gemini\s+Models|Google\s+AI|More|$)/i);
      if (gMatch) { const s = parsePoolBlock(gMatch[1], 'gemini', now); if (s) found.push(s); }
      if (cMatch) { const s = parsePoolBlock(cMatch[1], 'claude', now); if (s) found.push(s); }
      if (!found.length) { const fb = parsePoolBlock(text, 'gemini', now); if (fb) found.push(fb); }
      return found;
    }

    function extractQuotaFromJson(data) {
      if (!data || typeof data !== 'object') return;
      const now = Date.now();
      const stack = [data];
      let visited = 0;
      while (stack.length && visited < 400) {
        const cur = stack.pop();
        visited++;
        if (!cur || typeof cur !== 'object') continue;
        if (Array.isArray(cur)) { for (let i = 0; i < cur.length; i++) stack.push(cur[i]); continue; }
        const keys = Object.keys(cur);
        if (keys.some((k) => /remainingFraction|remainingPercent|weeklyLimit|fiveHourLimit|quotaInfo/i.test(k))) {
          const label = String(cur.model || cur.modelId || cur.pool || cur.name || cur.family || '');
          const pool = inferPool(label);
          let weeklyPct = null, fiveHourPct = null;
          if (typeof cur.remainingFraction === 'number') weeklyPct = cur.remainingFraction <= 1 ? cur.remainingFraction * 100 : cur.remainingFraction;
          else if (typeof cur.remainingPercent === 'number') weeklyPct = cur.remainingPercent;
          else if (typeof cur.weeklyRemainingPercent === 'number') weeklyPct = cur.weeklyRemainingPercent;
          if (typeof cur.fiveHourRemainingPercent === 'number') fiveHourPct = cur.fiveHourRemainingPercent;
          const resetRaw = cur.resetTime || cur.weeklyResetTime || cur.resetsAt;
          const resetMs = typeof resetRaw === 'string' ? parseDurationMs(resetRaw) : null;
          if (weeklyPct !== null || fiveHourPct !== null) {
            recordSnapshot({ ts: now, pool, weeklyPct, fiveHourPct, weeklyResetAt: resetMs !== null ? now + resetMs : null, source: 'network' });
          }
        }
        for (let i = 0; i < keys.length; i++) { const v = cur[keys[i]]; if (v && typeof v === 'object') stack.push(v); }
      }
    }

    function inspectRequestBody(url, body) {
      if (!body || typeof body !== 'string') return;
      if (!/send|chat|message|turn|cascade|prompt|generate|interact/i.test(String(url || ''))) return;
      try {
        const obj = JSON.parse(body);
        const model = obj.model || obj.modelId || obj.modelName || (obj.config && obj.config.model);
        const mode = obj.thinkingLevel || obj.effort || obj.reasoningEffort || obj.mode;
        const turbo = typeof obj.turbo === 'boolean' ? obj.turbo : undefined;
        if (model || obj.prompt || obj.message || obj.messages || obj.input) recordEvent({ model, mode, turbo });
      } catch (_) {}
    }

    function hookNetwork() {
      if (global.__AGU_NET_HOOKED__) return;
      global.__AGU_NET_HOOKED__ = true;
      if (typeof global.fetch === 'function') {
        const origFetch = global.fetch;
        global.fetch = function (input, init) {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          try { if (init && typeof init.body === 'string') inspectRequestBody(url, init.body); } catch (_) {}
          const p = origFetch.apply(this, arguments);
          if (/quota|usage|limit|credit|status|model/i.test(url)) {
            p.then((res) => {
              try { const ct = res.headers && res.headers.get('content-type'); if (ct && ct.includes('json')) res.clone().json().then(extractQuotaFromJson).catch(() => {}); } catch (_) {}
            }).catch(() => {});
          }
          return p;
        };
      }
      if (global.XMLHttpRequest && global.XMLHttpRequest.prototype) {
        const origOpen = global.XMLHttpRequest.prototype.open;
        const origSend = global.XMLHttpRequest.prototype.send;
        global.XMLHttpRequest.prototype.open = function (_m, url) { this.__aguUrl = String(url || ''); return origOpen.apply(this, arguments); };
        global.XMLHttpRequest.prototype.send = function (body) {
          try {
            if (typeof body === 'string') inspectRequestBody(this.__aguUrl, body);
            if (/quota|usage|limit|credit|status|model/i.test(this.__aguUrl || '')) {
              this.addEventListener('load', () => {
                try { if (typeof this.responseText === 'string' && this.responseText.trim().startsWith('{')) extractQuotaFromJson(JSON.parse(this.responseText)); } catch (_) {}
              });
            }
          } catch (_) {}
          return origSend.apply(this, arguments);
        };
      }
    }

    function hookUserInputs() {
      if (global.__AGU_INPUT_HOOKED__) return;
      global.__AGU_INPUT_HOOKED__ = true;
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
        const t = e.target;
        if (!t) return;
        if (t.tagName === 'TEXTAREA' || t.isContentEditable || t.getAttribute('role') === 'textbox') {
          const text = (t.value !== undefined ? t.value : t.innerText || '').trim();
          if (text.length > 0) recordEvent({});
        }
      }, true);
      document.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest && e.target.closest('button, [role="button"]');
        if (!btn || btn.closest('.agu-overlay')) return;
        const label = (btn.getAttribute('aria-label') || btn.getAttribute('title') || btn.innerText || '').trim();
        if (/^(send|submit|run)$/i.test(label) || /send\s+message/i.test(label)) recordEvent({});
      }, true);
    }

    function updatePrefs(patch) {
      store.prefs = Object.assign(defaultPrefs(), store.prefs || {}, patch || {});
      saveStore(store);
      notify();
    }

    function scanElementForUsage(el) {
      if (!el) return 0;
      const snaps = parseUsagePopupText(el.innerText || el.textContent || '');
      let count = 0;
      snaps.forEach((s) => { if (recordSnapshot(s)) count++; });
      return count;
    }

    function clearData() {
      const keepPrefs = Object.assign(defaultPrefs(), store.prefs || {});
      store = defaultStore();
      store.prefs = keepPrefs;
      saveStore(store);
      notify();
    }

    return {
      start() {
        hookNetwork();
        hookUserInputs();
        if (!global.__AGU_INITIAL_DATA__ && (store.snapshots.length || store.events.length)) {
          saveStore(store);
        }
      },
      getStore: () => store,
      updatePrefs,
      recordSnapshot,
      recordEvent,
      scanElementForUsage,
      parseUsagePopupText,
      clearData,
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      onToast(fn) { toastListeners.add(fn); return () => toastListeners.delete(fn); }
    };
  }

  global.__AGU_CREATE_COLLECTOR__ = createCollector;
})(typeof window !== 'undefined' ? window : globalThis);
