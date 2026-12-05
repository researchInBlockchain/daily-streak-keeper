import { SITES, enabledSites } from '../src/sites.js';
import { DEFAULT_SETTINGS } from '../src/lib.js';
import {
  $, esc, send, loadAll, onStoreChange, currentToday, statusHTML, lastDays, weekHTML, timeAgo, siteActions,
} from './common.js';

const openDash = (hash = '') => {
  chrome.tabs.create({ url: chrome.runtime.getURL(`ui/dashboard.html${hash}`) });
  window.close();
};

async function render() {
  const { settings: stored = {}, days, history = [], accounts = {}, busy } = await loadAll();
  const settings = { ...DEFAULT_SETTINGS, ...stored, sites: { ...DEFAULT_SETTINGS.sites, ...(stored.sites ?? {}) } };
  const sites = enabledSites(settings);
  $('#sites').innerHTML = sites.map((site) => {
    const today = currentToday(days, site);
    return `<section class="card">
      <div class="site-name">${esc(SITES[site].name)}${accounts[site]?.username ? ` · ${esc(accounts[site].username)}` : ''}</div>
      ${statusHTML(today, busy)}
      <div class="actions">${siteActions(site, today, busy)}${today.code ? '<button data-act="code">View code</button>' : ''}</div>
      <div class="week-dots">${weekHTML(lastDays(history, today))}</div>
    </section>`;
  }).join('') || '<section class="card muted">No sites turned on. <a href="#" data-act="sites">Choose sites</a>.</section>';

  const hint = $('#hint');
  if (!Object.keys(accounts).length) {
    hint.hidden = false;
    hint.innerHTML = 'First time here? <a href="#" data-act="guide">Open the 2-minute setup guide</a>.';
  } else if (settings.enabled === false) {
    hint.hidden = false;
    hint.innerHTML = 'Automatic runs are <b>off</b>. <a href="#" data-act="settings">Turn them on</a>.';
  } else {
    hint.hidden = true;
  }

  const lastRun = Math.max(0, ...sites.map((s) => days?.[s]?.lastRun ?? 0));
  const mode = settings.autoSubmit === false ? 'asks before submitting' : 'submits automatically';
  $('#footer').innerHTML = `${mode}${lastRun ? ` · last run ${timeAgo(lastRun)}` : ''}`;
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  e.preventDefault();
  const { act, site } = el.dataset;
  if (act === 'login') { chrome.tabs.create({ url: SITES[site].loginUrl }); window.close(); }
  if (act === 'guide') openDash('#setup');
  if (act === 'sites') openDash('#setup');
  if (act === 'settings') openDash('#settings');
  if (act === 'code') openDash('#today');
  if (act === 'run' || act === 'submit') {
    el.disabled = true;
    el.textContent = 'Working…';
    send({ type: act, site }); // progress shows up through storage changes
  }
});
$('#open-dash').addEventListener('click', () => openDash());

onStoreChange(render);
render();
