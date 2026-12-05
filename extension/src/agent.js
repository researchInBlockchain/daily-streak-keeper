// Chrome-side orchestration: per-site state in chrome.storage.local, site requests through a
// short-lived background tab on that site, notifications.
import { DEFAULT_SETTINGS, firstLine } from './lib.js';
import { SITES, enabledSites } from './sites.js';
import { solve } from './solver.js';
import { chat } from './ai.js';
import { CF_LANG, submitUrl, prefillSubmitForm } from './codeforces.js';

const DONE = ['accepted', 'already_solved'];

// ---------------------------------------------------------------- storage

export async function getSettings() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  return {
    ...DEFAULT_SETTINGS, ...settings,
    ai: { ...DEFAULT_SETTINGS.ai, ...(settings.ai ?? {}) },
    sites: { ...DEFAULT_SETTINGS.sites, ...(settings.sites ?? {}) },
  };
}

export async function ensureDefaults() {
  await chrome.storage.local.set({ settings: await getSettings() });
}

let logChain = Promise.resolve();
export function log(level, msg, site) {
  logChain = logChain.then(async () => {
    const { log: entries = [] } = await chrome.storage.local.get('log');
    entries.push({ t: Date.now(), level, msg: site ? `[${SITES[site].name}] ${msg}` : String(msg) });
    await chrome.storage.local.set({ log: entries.slice(-300) });
  }).catch(() => {});
  return logChain;
}

async function loadToday(site) {
  const { days = {} } = await chrome.storage.local.get('days');
  const date = SITES[site].date();
  const t = days[site];
  return t && t.date === date ? t : { site, date, status: 'pending', attempts: 0 };
}

async function saveToday(today) {
  const { days = {} } = await chrome.storage.local.get('days');
  await chrome.storage.local.set({ days: { ...days, [today.site]: today } });
}

async function addHistory(today) {
  const { history = [] } = await chrome.storage.local.get('history');
  const p = today.problem ?? {};
  const entry = {
    site: today.site, date: today.date, id: p.id, title: p.title, link: p.link, difficulty: p.difficulty,
    status: today.status, source: today.source ?? '', runtime: today.runtime ?? '',
  };
  const rest = history.filter((h) => !((h.site ?? 'leetcode') === today.site && h.date === today.date));
  await chrome.storage.local.set({ history: [...rest, entry].sort((a, b) => a.date.localeCompare(b.date)).slice(-500) });
}

async function notify(settings, id, title, message) {
  if (!settings.notify) return;
  try {
    await chrome.notifications.create(id, {
      type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title, message, priority: 0,
    });
  } catch { /* notifications blocked by the OS: ignore */ }
}

// ------------------------------------------------------------ site tab

// Runs inside the site's tab (content-script world). Requests from there count as coming from
// the site itself, so the browser sends your login cookies and the site's own Origin/Referer.
function pageFetch(url, method, body, form, headers) {
  let payload;
  if (form) {
    payload = new FormData();
    for (const [k, v] of Object.entries(form)) payload.append(k, v);
  } else if (body != null) {
    payload = JSON.stringify(body);
    headers = { 'Content-Type': 'application/json', ...headers };
  }
  // no-store: "solved today?" answers must be fresh, not from the browser cache
  return fetch(url, { method, credentials: 'include', cache: 'no-store', headers, body: payload })
    .then(async (r) => ({ status: r.status, text: await r.text() }))
    .catch((e) => ({ status: 0, text: String(e) }));
}

function waitForLoad(tabId, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const finish = (fn) => { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(listener); fn(); };
    const listener = (id, info) => { if (id === tabId && info.status === 'complete') finish(resolve); };
    const timer = setTimeout(() => finish(() => reject(new Error('The site took too long to load.'))), timeoutMs);
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((t) => { if (t.status === 'complete') finish(resolve); }).catch(() => {});
  });
}

async function openTab(url, active = false) {
  try {
    const tab = await chrome.tabs.create({ url, active });
    return tab.id;
  } catch {
    // No browser window open (browser running in the background): use a minimized one.
    const win = await chrome.windows.create({ url, focused: active, state: active ? 'normal' : 'minimized' });
    return win.tabs[0].id;
  }
}

async function withSiteTab(site, fn) {
  const { helper, csrfCookie } = SITES[site];
  const tabId = await openTab(helper[0]);
  let i = 0;
  try {
    await waitForLoad(tabId);
    const transport = async (url, { method = 'GET', body, form, headers = {} } = {}) => {
      if (csrfCookie) {
        headers = { [csrfCookie.header]: (await chrome.cookies.get(csrfCookie))?.value ?? '', ...headers };
      }
      for (;;) {
        try {
          const [inj] = await chrome.scripting.executeScript({
            target: { tabId }, func: pageFetch, args: [url, method, body ?? null, form ?? null, headers],
          });
          const { status, text } = inj?.result ?? { status: 0, text: '' };
          let json = null;
          try { json = JSON.parse(text); } catch { /* not JSON */ }
          return { status, json, text };
        } catch (e) {
          // Could not run in this page: switch the helper tab to the next page type.
          if (++i >= helper.length) throw e;
          await chrome.tabs.update(tabId, { url: helper[i] });
          await waitForLoad(tabId);
        }
      }
    };
    return await fn(new SITES[site].Client(transport));
  } finally {
    chrome.tabs.remove(tabId).catch(() => {});
  }
}

async function fetchText(url) {
  const r = await fetch(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`);
  return r.text();
}

async function hasPermission(site) {
  return chrome.permissions.contains({ origins: SITES[site].origins });
}

// ------------------------------------------------------------------ runs

let busy = false;

async function exclusive(fn) {
  if (busy) return { busy: true };
  busy = true;
  await chrome.storage.local.set({ busy: true });
  // Keep the service worker alive during long judge/AI waits.
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  try {
    return await fn();
  } finally {
    clearInterval(keepAlive);
    busy = false;
    await chrome.storage.local.set({ busy: false });
  }
}

async function needsLogin(today, settings) {
  const s = SITES[today.site];
  Object.assign(today, { status: 'needs_login', message: `Log in to ${s.name} in this browser. The extension will continue on its own.` });
  await log('warn', 'Not logged in.', today.site);
  if (!today.loginNotified) {
    today.loginNotified = true;
    await notify(settings, `login-${today.site}`, `Log in to ${s.name}`, `Streak Keeper needs you to be logged in to ${s.name} in this browser.`);
  }
  return today;
}

function shouldSkipAuto(today, settings) {
  if (!settings.enabled) return true;
  if (DONE.includes(today.status)) return true;
  // A prefilled Codeforces submit stays "ready" until we see your accepted submission.
  if (today.status === 'ready') return !SITES[today.site].manualSubmit;
  if (today.status === 'failed') {
    return today.attempts >= 3 || Date.now() - (today.lastRun ?? 0) < 2 * 3600e3;
  }
  return false;
}

// Settings for one site: Codeforces never submits by itself.
const siteSettings = (site, settings) => (SITES[site].manualSubmit ? { ...settings, autoSubmit: false } : settings);

async function runSite(site, settings, manual) {
  const s = SITES[site];
  const today = await loadToday(site);
  if (!manual && shouldSkipAuto(today, settings)) return today;
  if (DONE.includes(today.status)) return today;
  if (!(await hasPermission(site))) {
    Object.assign(today, { status: 'failed', attempts: 99, message: `Allow access to ${s.name} in the dashboard (Sites).` });
    await saveToday(today);
    return today;
  }
  if (s.sessionCookie && !(await chrome.cookies.get(s.sessionCookie))?.value) {
    await saveToday(await needsLogin(today, settings));
    return today;
  }

  const waitingForYou = today.status === 'ready' && s.manualSubmit;
  if (!waitingForYou) {
    today.attempts = (today.attempts ?? 0) + 1;
    Object.assign(today, { lastRun: Date.now(), status: 'running', message: `Working on today's ${s.name} problem…` });
    await saveToday(today);
    await log('info', manual ? 'Run started by you.' : 'Automatic run started.', site);
  }

  try {
    await withSiteTab(site, async (client) => {
      const me = await client.whoami();
      if (!me) return needsLogin(today, settings);
      delete today.loginNotified;
      const { accounts = {} } = await chrome.storage.local.get('accounts');
      await chrome.storage.local.set({ accounts: { ...accounts, [site]: { username: me.username, checkedAt: Date.now() } } });

      if (waitingForYou) {
        if (await client.solvedToday(me)) Object.assign(today, { status: 'accepted', message: 'Accepted. You submitted it.' });
        return;
      }

      const d = await client.today(me);
      if (d.date) today.date = d.date;
      today.problem = d.problem;
      await log('info', `Today: ${d.problem.id}. ${d.problem.title} [${d.problem.difficulty}]`, site);
      if (d.solved) {
        Object.assign(today, { status: 'already_solved', message: 'Already solved today. Nice!', source: 'you' });
        return;
      }
      if (d.blocked) {
        Object.assign(today, { status: 'failed', attempts: 99, message: d.blocked });
        return;
      }
      const r = await solve({
        judge: client, q: d.q, settings: siteSettings(site, settings), chat,
        known: () => client.known?.(d.q, settings.language, fetchText) ?? (async function* () {})(),
        log: (level, msg) => log(level, msg, site),
      });
      Object.assign(today, {
        status: r.status, message: s.manualSubmit && r.status === 'ready' ? 'Solution ready. Click "Open & fill in", then Submit on Codeforces.' : r.message,
        source: r.source ?? '', code: r.code ?? today.code, lang: r.lang ?? settings.language,
        runtime: r.runtime ?? '', memory: r.memory ?? '',
      });
      await log(r.status === 'failed' ? 'error' : 'info', firstLine(r.message), site);
    });
  } catch (e) {
    Object.assign(today, { status: waitingForYou ? 'ready' : 'failed', message: e.message || String(e) });
    await log('error', e.message || String(e), site);
  }

  await saveToday(today);
  if (today.status !== 'needs_login') await addHistory(today);
  const title = today.problem ? `${s.name}: ${today.problem.title}` : `Today's ${s.name} problem`;
  if (today.status === 'accepted') {
    await notify(settings, `result-${site}`, 'Daily problem solved ✓', `${title} - Accepted`);
  } else if (today.status === 'ready' && !waitingForYou) {
    await notify(settings, `result-${site}`, 'Solution ready - click Submit', title);
  } else if (today.status === 'failed' && (manual || today.attempts >= 3) && !today.failNotified) {
    today.failNotified = true;
    await saveToday(today);
    await notify(settings, `result-${site}`, 'Could not solve today\'s problem', `${title}: ${firstLine(today.message)}`);
  }
  return today;
}

// Runs every enabled site (or just `site`), one after another.
export function runDaily({ manual = false, site } = {}) {
  return exclusive(async () => {
    const settings = await getSettings();
    if (!navigator.onLine) {
      if (manual) await log('warn', 'You are offline.');
      return null;
    }
    const out = {};
    for (const id of site ? [site] : enabledSites(settings)) out[id] = await runSite(id, settings, manual);
    return out;
  });
}

// "Ask me first" mode: submit the solution that is waiting. On Codeforces: open the submit
// page with the code filled in, for you to click Submit.
export function submitReady(site) {
  return exclusive(async () => {
    const settings = await getSettings();
    const today = await loadToday(site);
    if (today.status !== 'ready' || !today.code || !today.problem) throw new Error('Nothing is waiting to be submitted.');
    if (SITES[site].manualSubmit) return openPrefilled(today);

    Object.assign(today, { status: 'running', message: 'Submitting…' });
    await saveToday(today);
    try {
      await withSiteTab(site, async (client) => {
        const q = site === 'leetcode'
          ? { questionId: today.problem.questionId, titleSlug: today.problem.slug }
          : { questionFrontendId: today.problem.id, slug: today.problem.slug };
        const r = await client.submit(q, today.lang, today.code);
        Object.assign(today, r.ok
          ? { status: 'accepted', runtime: r.runtime ?? '', memory: r.memory ?? '', message: r.runtime ? `Accepted (${r.runtime}).` : 'Accepted.' }
          : { status: 'failed', message: firstLine(r.feedback) });
      });
    } catch (e) {
      Object.assign(today, { status: 'ready', message: `Submit failed: ${e.message}` });
    }
    await saveToday(today);
    await addHistory(today);
    await log(today.status === 'accepted' ? 'info' : 'error', `Submit: ${firstLine(today.message)}`, site);
    if (today.status === 'accepted') await notify(settings, `result-${site}`, 'Daily problem solved ✓', `${today.problem.title} - Accepted`);
    return today;
  });
}

// Opens the Codeforces submit page in front and keeps trying to fill it in for 3 minutes
// (the Cloudflare check may come first; once you pass it, the form appears).
async function openPrefilled(today) {
  const tabId = await openTab(submitUrl(today.problem), true);
  const lang = (CF_LANG[today.lang] ?? CF_LANG.python3).source;
  for (let i = 0; i < 90; i++) {
    try {
      const [inj] = await chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN', func: prefillSubmitForm, args: [today.code, lang],
      });
      if (inj?.result) {
        today.message = 'Filled in on Codeforces. Click Submit there; this updates once it is accepted.';
        await saveToday(today);
        await log('info', 'Opened the submit page with the code filled in.', today.site);
        return today;
      }
    } catch { /* page still loading or showing the check */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('Could not fill in the Codeforces submit page. Paste the code from the dashboard instead.');
}

export async function testAI(ai) {
  const reply = await chat(ai, [{ role: 'user', content: 'Reply with exactly: OK' }]);
  return reply.trim().slice(0, 60);
}

// You just logged in to LeetCode: if we were waiting for that, try again now.
export async function onLogin(site) {
  const today = await loadToday(site);
  if (today.status === 'needs_login') await runDaily({ site });
}
