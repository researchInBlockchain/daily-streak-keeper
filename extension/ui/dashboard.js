import { LANGS, DEFAULT_SETTINGS, firstLine } from '../src/lib.js';
import { AI_PROVIDERS } from '../src/ai.js';
import { SITES } from '../src/sites.js';
import {
  $, esc, send, loadAll, onStoreChange, currentToday, statusHTML, lastDays, weekHTML,
  sourceLabel, toneOf, siteActions, problemName,
} from './common.js';

let settings = structuredClone(DEFAULT_SETTINGS);
const merge = (s = {}) => ({
  ...DEFAULT_SETTINGS, ...s,
  ai: { ...DEFAULT_SETTINGS.ai, ...(s.ai ?? {}) }, sites: { ...DEFAULT_SETTINGS.sites, ...(s.sites ?? {}) },
});

// ------------------------------------------------------------ settings I/O

async function saveSettings(patch) {
  settings = { ...settings, ...patch, ai: { ...settings.ai, ...(patch.ai ?? {}) }, sites: { ...settings.sites, ...(patch.sites ?? {}) } };
  await chrome.storage.local.set({ settings });
  const badge = $('#saved');
  badge.hidden = false;
  clearTimeout(saveSettings.t);
  saveSettings.t = setTimeout(() => { badge.hidden = true; }, 1500);
}

function fillStaticControls() {
  $('#language').innerHTML = Object.entries(LANGS)
    .map(([slug, l]) => `<option value="${slug}">${esc(l.name)}</option>`).join('');
  $('#ai-provider').innerHTML = Object.entries(AI_PROVIDERS)
    .map(([id, p]) => `<option value="${id}">${esc(p.label)}</option>`).join('');
}

function applySettingsToForm() {
  $('#language').value = settings.language;
  document.querySelector(`input[name=mode][value=${settings.autoSubmit ? 'auto' : 'ask'}]`).checked = true;
  $('#useAI').checked = settings.useAI;
  $('#ai-provider').value = settings.ai.provider;
  $('#ai-model').value = settings.ai.model;
  $('#ai-key').value = settings.ai.apiKey;
  for (const k of ['enabled', 'notify', 'useRepo']) $(`#${k}`).checked = !!settings[k];
  $('#maxSubmissions').value = settings.maxSubmissions;
  $('#maxAIAttempts').value = settings.maxAIAttempts;
  $('#flow-max').textContent = settings.maxSubmissions;
  updateAIHelp();
}

function updateAIHelp() {
  const p = AI_PROVIDERS[$('#ai-provider').value];
  $('#ai-model').placeholder = p.defaultModel;
  $('#ai-help').innerHTML =
    `Get a free key: <a href="${p.keyUrl}" target="_blank" rel="noopener">${esc(new URL(p.keyUrl).host)}</a>. ${esc(p.keyHelp)} ` +
    'The key is stored only in this browser and sent only to that provider.';
  $('#ai-fields').classList.toggle('off', !$('#useAI').checked);
}

function wireForm() {
  $('#language').addEventListener('change', (e) => saveSettings({ language: e.target.value }));
  document.querySelectorAll('input[name=mode]').forEach((r) =>
    r.addEventListener('change', () => saveSettings({ autoSubmit: r.value === 'auto' })));
  for (const k of ['enabled', 'notify', 'useRepo']) {
    $(`#${k}`).addEventListener('change', (e) => saveSettings({ [k]: e.target.checked }));
  }
  for (const [k, lo, hi] of [['maxSubmissions', 1, 10], ['maxAIAttempts', 1, 8]]) {
    $(`#${k}`).addEventListener('change', (e) => {
      const v = Math.min(hi, Math.max(lo, parseInt(e.target.value, 10) || DEFAULT_SETTINGS[k]));
      e.target.value = v;
      saveSettings({ [k]: v });
      if (k === 'maxSubmissions') $('#flow-max').textContent = v;
    });
  }

  // AI: host permission for the provider is requested on a user click, as Chrome requires.
  $('#useAI').addEventListener('change', async (e) => {
    if (e.target.checked) {
      const origin = AI_PROVIDERS[$('#ai-provider').value].origin;
      const granted = await chrome.permissions.request({ origins: [origin] });
      if (!granted) { e.target.checked = false; return; }
    }
    updateAIHelp();
    saveSettings({ useAI: e.target.checked });
  });
  $('#ai-provider').addEventListener('change', () => {
    updateAIHelp();
    saveSettings({ ai: { provider: $('#ai-provider').value } });
  });
  $('#ai-model').addEventListener('change', (e) => saveSettings({ ai: { model: e.target.value.trim() } }));
  $('#ai-key').addEventListener('change', (e) => saveSettings({ ai: { apiKey: e.target.value.trim() } }));
  $('#ai-show').addEventListener('click', () => {
    const k = $('#ai-key');
    k.type = k.type === 'password' ? 'text' : 'password';
  });
  $('#ai-test').addEventListener('click', async () => {
    const provider = $('#ai-provider').value;
    const out = $('#ai-result');
    const granted = await chrome.permissions.request({ origins: [AI_PROVIDERS[provider].origin] });
    if (!granted) { out.className = 'bad'; out.textContent = 'Permission to contact the provider was not granted.'; return; }
    const ai = { provider, model: $('#ai-model').value.trim(), apiKey: $('#ai-key').value.trim() };
    if (!ai.apiKey) { out.className = 'bad'; out.textContent = 'Paste a key first.'; return; }
    await saveSettings({ ai });
    out.className = '';
    out.textContent = 'Testing…';
    const r = await send({ type: 'testAI', ai });
    out.className = r?.ok ? 'ok' : 'bad';
    out.textContent = r?.ok ? `Works ✓ (the AI replied "${r.result}")` : `Didn't work: ${firstLine(r?.error ?? 'no response')}`;
  });

  $('#try-run').addEventListener('click', () => { send({ type: 'run' }); location.hash = '#today'; });

  // Turning a site on asks for its host permission (needs this click, as the browser requires).
  $('#site-list').addEventListener('change', async (e) => {
    const site = e.target.dataset.site;
    if (!site) return;
    if (e.target.checked) {
      const granted = await chrome.permissions.request({ origins: SITES[site].origins });
      if (!granted) { e.target.checked = false; return; }
    }
    await saveSettings({ sites: { [site]: e.target.checked } });
    render();
  });
  $('#clear-log').addEventListener('click', () => chrome.storage.local.set({ log: [] }));
}

// ------------------------------------------------------------- rendering

async function renderSetup(accounts, days) {
  const rows = await Promise.all(Object.entries(SITES).map(async ([id, site]) => {
    const on = !!settings.sites[id];
    let state = '';
    if (on) {
      const session = site.sessionCookie ? !!(await chrome.cookies.get(site.sessionCookie))?.value : null;
      const needs = days?.[id]?.status === 'needs_login' || session === false;
      state = accounts[id] && !needs
        ? `<span class="pill ok">Logged in${accounts[id].username ? ` as ${esc(accounts[id].username)}` : ''}</span>`
        : needs ? '<span class="pill warn">Not logged in</span>' : '<span class="pill">Checked on the first run</span>';
    }
    return { id, on, ok: on && accounts[id] && !state.includes('warn'), html: `<div class="site-row">
      <label><input type="checkbox" data-site="${id}" ${on ? 'checked' : ''}> ${esc(site.name)}</label>
      <span class="muted small">${esc(site.what)}</span> ${state}
      ${on && !state.includes('pill ok') ? `<a class="btn small" href="${esc(site.loginUrl)}" target="_blank" rel="noopener">Log in</a>` : ''}
    </div>` };
  }));
  $('#site-list').innerHTML = rows.map((r) => r.html).join('');
  const chosen = rows.filter((r) => r.on);
  const loggedIn = chosen.length > 0 && chosen.every((r) => r.ok);
  $('#step-login').className = `step ${loggedIn ? 'done' : 'todo'}`;

  const tried = Object.keys(accounts).length > 0;
  $('#step-try').className = `step ${tried ? 'done' : ''}`;
  const needsAI = settings.sites.gfg || settings.sites.codeforces;
  $('#step-ai').className = `step ${settings.useAI && settings.ai.apiKey ? 'done' : needsAI ? 'todo' : 'optional'}`;
  const required = [loggedIn, true, true, tried];
  const n = required.filter(Boolean).length;
  const pill = $('#setup-progress');
  pill.textContent = n === required.length ? 'All set ✓' : `${n} of ${required.length} done`;
  pill.className = `pill ${n === required.length ? 'ok' : 'warn'}`;
}

function renderToday(days, busy, history) {
  const sites = Object.keys(SITES).filter((id) => settings.sites[id]);
  const openCode = location.hash === '#today';
  $('#today-sites').innerHTML = sites.map((site) => {
    const today = currentToday(days, site);
    const p = today.problem;
    return `<div class="today-site">
      <div class="section-head"><h3>${esc(SITES[site].name)}</h3><span class="muted small">${esc(today.date)}</span></div>
      ${statusHTML(today, busy)}
      <div class="actions">${siteActions(site, today, busy)}
        ${p?.link ? `<a class="btn" href="${esc(p.link)}" target="_blank" rel="noopener">Open problem</a>` : ''}</div>
      ${today.code ? `<details ${openCode ? 'open' : ''}><summary>Show the code${today.lang ? ` (${esc(LANGS[today.lang]?.name ?? today.lang)})` : ''}</summary>
        <pre class="code"><code>${esc(today.code)}</code></pre></details>` : ''}
      <div class="week-wrap"><div class="label">Last 14 days</div>
        <div class="week-dots">${weekHTML(lastDays(history, today, 14))}</div></div>
    </div>`;
  }).join('') || '<p class="muted">No sites turned on yet. Choose them in the setup guide below.</p>';
}

const RESULT = {
  accepted: 'Accepted', already_solved: 'Solved by you', ready: 'Waiting for you',
  failed: 'Not solved', needs_login: 'Login needed',
};

function renderHistory(history) {
  const rows = [...history].reverse().slice(0, 60);
  const solved = history.filter((h) => ['accepted', 'already_solved'].includes(h.status)).length;
  $('#history-summary').textContent = history.length ? `${solved} of ${history.length} site-days solved` : '';
  $('#history-rows').innerHTML = rows.length
    ? rows.map((h) => `<tr>
        <td>${esc(h.date)}</td>
        <td>${esc(SITES[h.site ?? 'leetcode']?.name ?? h.site)}</td>
        <td>${h.title ? `<a href="${esc(h.link ?? `https://leetcode.com/problems/${h.slug}/`)}" target="_blank" rel="noopener">${problemName(h.site ?? 'leetcode', h)}</a>` : '-'}</td>
        <td>${h.difficulty ? `<span class="pill diff-${esc(h.difficulty)}">${esc(h.difficulty)}</span>` : ''}</td>
        <td><span class="pill ${toneOf(h.status)}">${esc(RESULT[h.status] ?? h.status)}</span></td>
        <td class="muted">${esc(sourceLabel(h.source))}${h.runtime ? ` · ${esc(h.runtime)}` : ''}</td>
      </tr>`).join('')
    : '<tr><td colspan="6" class="muted">Nothing yet. Results appear here after the first run.</td></tr>';
}

function renderLog(log) {
  const rows = [...log].reverse().slice(0, 150);
  $('#log-rows').innerHTML = rows.length
    ? rows.map((l) => `<li class="${esc(l.level)}"><time>${esc(new Date(l.t).toLocaleString())}</time><span>${esc(l.msg)}</span></li>`).join('')
    : '<li class="muted">No activity yet.</li>';
}

async function render() {
  const data = await loadAll();
  const history = data.history ?? [];
  renderToday(data.days, data.busy, history);
  renderHistory(history);
  renderLog(data.log ?? []);
  await renderSetup(data.accounts ?? {}, data.days);
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('button[data-act]');
  if (!el) return;
  const { act, site } = el.dataset;
  if (act === 'login') { chrome.tabs.create({ url: SITES[site].loginUrl }); return; }
  el.disabled = true;
  el.textContent = 'Working…';
  send({ type: act, site });
});

async function init() {
  fillStaticControls();
  const { settings: s } = await chrome.storage.local.get('settings');
  settings = merge(s);
  applySettingsToForm();
  wireForm();
  await render();
  onStoreChange((changes) => {
    if (changes.settings) {
      settings = merge(changes.settings.newValue);
    }
    render();
  });
  chrome.cookies.onChanged.addListener(({ cookie }) => {
    if (cookie.name === 'LEETCODE_SESSION') render();
  });
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
}

init();
