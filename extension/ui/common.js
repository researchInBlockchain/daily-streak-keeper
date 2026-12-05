// Helpers shared by the popup and the dashboard.
import { SITES } from '../src/sites.js';

export const $ = (sel, root = document) => root.querySelector(sel);

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const send = (msg) => chrome.runtime.sendMessage(msg);

export const loadAll = () =>
  chrome.storage.local.get(['settings', 'days', 'history', 'accounts', 'log', 'busy']);

export function onStoreChange(cb) {
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local') cb(changes); });
}

// Today's state for display. A stored day from an earlier date counts as not run yet.
export function currentToday(days, site) {
  const date = SITES[site].date();
  const t = days?.[site];
  return t && t.date === date ? t : { site, date, status: 'pending' };
}

export function statusInfo(today, busy) {
  const s = busy && today.status !== 'running' ? 'running' : today.status;
  const map = {
    pending: { tone: 'idle', icon: '○', label: 'Not run yet today' },
    running: { tone: 'busy', icon: '⟳', label: 'Working on today\'s problem…' },
    accepted: { tone: 'ok', icon: '✓', label: 'Solved. Accepted' },
    already_solved: { tone: 'ok', icon: '✓', label: 'Already solved today' },
    ready: { tone: 'warn', icon: '!', label: 'Solution ready. Waiting for you' },
    needs_login: { tone: 'warn', icon: '!', label: `Log in to ${SITES[today.site]?.name ?? 'the site'}` },
    failed: { tone: 'bad', icon: '✕', label: 'Couldn\'t solve it automatically' },
  };
  return map[s] ?? map.pending;
}

export function statusHTML(today, busy) {
  const info = statusInfo(today, busy);
  const p = today.problem;
  const msg = today.status === 'pending'
    ? 'It runs on its own every 20 minutes while the browser is open, at start-up and when the laptop wakes.'
    : today.message ?? '';
  return `
    <div class="status tone-${info.tone}">
      <div class="badge"><span>${info.icon}</span></div>
      <div>
        <div class="status-label">${esc(info.label)}</div>
        <div class="status-msg muted small">${esc(msg)}</div>
      </div>
    </div>
    ${p ? `<div class="problem">
      <a href="${esc(p.link)}" target="_blank" rel="noopener">${problemName(today.site, p)}</a>
      <span class="pill diff-${esc(p.difficulty)}">${esc(p.difficulty)}</span>
      ${today.source ? `<span class="pill">${esc(sourceLabel(today.source))}</span>` : ''}
    </div>` : ''}`;
}

export const problemName = (site, p) =>
  `${site === 'leetcode' || site === 'codeforces' ? `${esc(p.id)}. ` : ''}${esc(p.title)}`;

export function sourceLabel(src = '') {
  if (src === 'you') return 'solved by you';
  if (src.startsWith('repo:')) return 'known solution';
  if (src.startsWith('editorial:')) return 'official editorial';
  if (src.startsWith('ai:')) return `AI (${src.slice(3)})`;
  return src;
}

export const toneOf = (status) =>
  ({ accepted: 'ok', already_solved: 'ok', ready: 'warn', needs_login: 'warn', failed: 'bad' })[status] ?? '';

// Last n days of one site (in that site's own day boundaries), oldest first.
export function lastDays(history = [], today, n = 7) {
  const site = today.site;
  const byDate = Object.fromEntries(history.filter((h) => (h.site ?? 'leetcode') === site).map((h) => [h.date, h.status]));
  if (today.status !== 'pending') byDate[today.date] = today.status;
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = SITES[site].date(new Date(Date.now() - i * 86400e3));
    out.push({
      date,
      label: i === 0 ? 'Today' : new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }),
      tone: toneOf(byDate[date]),
    });
  }
  return out;
}

export const weekHTML = (days) =>
  days.map((d) => `<div class="day ${d.tone}" title="${esc(d.date)}"><i></i>${esc(d.label)}</div>`).join('');

export function timeAgo(t) {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleString();
}

// Buttons for one site's card (popup and dashboard). Clicks are handled through data-act/data-site.
export function siteActions(site, today, busy) {
  const s = SITES[site];
  const a = (act, label, primary) =>
    `<button ${primary ? 'class="primary"' : ''} data-act="${act}" data-site="${site}" ${busy && act !== 'login' ? 'disabled' : ''}>${label}</button>`;
  const out = [];
  if (today.status === 'needs_login') out.push(a('login', `Log in to ${esc(s.name)}`, true));
  if (today.status === 'ready') out.push(a('submit', s.manualSubmit ? 'Open &amp; fill in' : 'Submit solution', true));
  if (!['accepted', 'already_solved', 'ready'].includes(today.status)) {
    out.push(a('run', busy ? 'Working…' : 'Solve now', today.status !== 'needs_login'));
  }
  return out.join('');
}
