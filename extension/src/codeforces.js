// Codeforces. No problem of the day; its streak counts a day with an accepted submission.
// Codeforces shows a Cloudflare check before submitting, which this extension does not try
// to get past: it picks an easy unsolved problem, gets a solution ready, then opens the
// submit page with the code filled in and you click Submit yourself.
import { htmlToText, localDate } from './lib.js';

const CF = 'https://codeforces.com';
export const CF_RATING = 800;

// Our language slug -> pattern for the option text in Codeforces' language dropdown.
export const CF_LANG = {
  python3: /^Python 3/, cpp: /G\+\+2[03]/, java: /^Java (21|17)/, javascript: /JavaScript/,
  kotlin: /^Kotlin (2|1\.9)/, csharp: /^C# 1[03]/, golang: /^Go /, rust: /^Rust/, c: /GNU GCC C11/,
};

export class Codeforces {
  constructor(transport) {
    this.t = transport;
  }

  async api(method) {
    const r = await this.t(`${CF}/api/${method}`, {});
    if (r.json?.status !== 'OK') throw new Error(`Codeforces API ${method.split('?')[0]}: ${r.json?.comment ?? `HTTP ${r.status}`}`);
    return r.json.result;
  }

  // The handle is in the page header when you are logged in.
  async whoami() {
    const r = await this.t(`${CF}/`, {});
    const m = r.text.match(/href="\/profile\/([\w.-]+)"[^>]*>[^<]*<\/a>\s*\|\s*<a href="\/[\w/]*logout/);
    return m ? { username: m[1] } : null;
  }

  async today(me) {
    const subs = await this.api(`user.status?handle=${encodeURIComponent(me.username)}`);
    const date = localDate();
    const doneToday = subs.find((s) => s.verdict === 'OK' && localDate(new Date(s.creationTimeSeconds * 1000)) === date);
    if (doneToday) {
      const p = doneToday.problem;
      return { date, solved: true, problem: problemInfo(p), q: null };
    }
    const solved = new Set(subs.filter((s) => s.verdict === 'OK').map((s) => `${s.problem.contestId}${s.problem.index}`));
    const { problems } = await this.api(`problemset.problems`);
    const p = problems.find((x) => x.rating === CF_RATING && x.type === 'PROGRAMMING' && x.contestId && !solved.has(`${x.contestId}${x.index}`));
    if (!p) throw new Error(`No unsolved ${CF_RATING}-rated Codeforces problem found.`);
    const html = (await this.t(`${CF}/problemset/problem/${p.contestId}/${p.index}`, {})).text;
    const start = html.indexOf('<div class="problem-statement">');
    if (start < 0) throw new Error('Could not read the Codeforces problem page (Cloudflare check?). Open codeforces.com once and try again.');
    const body = html.slice(start, html.indexOf('<script', start));
    return {
      date, solved: false, problem: problemInfo(p),
      q: { site: 'Codeforces', stdio: true, questionFrontendId: `${p.contestId}${p.index}`, title: p.name, difficulty: `rating ${p.rating}`, content: statementText(body) },
    };
  }

  // Did you get an accepted submission today (after the prefilled submit page was opened)?
  async solvedToday(me) {
    const subs = await this.api(`user.status?handle=${encodeURIComponent(me.username)}&from=1&count=20`);
    return subs.some((s) => s.verdict === 'OK' && localDate(new Date(s.creationTimeSeconds * 1000)) === localDate());
  }
}

const problemInfo = (p) => ({
  id: `${p.contestId}${p.index}`, title: p.name, slug: `${p.contestId}/${p.index}`, difficulty: `rating ${p.rating ?? '?'}`,
  link: `${CF}/problemset/problem/${p.contestId}/${p.index}`,
});

export const submitUrl = (problem) => `${CF}/contest/${problem.slug.replace('/', '/submit/')}`;

// Statement HTML -> text. Sample tests are <pre> blocks (often one <div> per line).
export function statementText(html) {
  return htmlToText(html
    .replace(/<div class="title">(Input|Output|Note)<\/div>/g, '\n$1:\n')
    .replace(/<div class="test-example-line[^"]*">([\s\S]*?)<\/div>/g, '$1\n')
    .replace(/\$\$\$/g, ''));
}

// Runs inside the Codeforces submit page (main world, where Codeforces' Ace editor lives).
// Fills in the language and the code; the user passes Cloudflare's check and clicks Submit.
export function prefillSubmitForm(code, langSource) {
  const form = document.querySelector('form.submit-form, form[action*="submit"]');
  const select = form?.querySelector('select[name=programTypeId]');
  const textarea = form?.querySelector('textarea[name=source], #sourceCodeTextarea');
  if (!select || !textarea) return false;
  const re = new RegExp(langSource);
  const opt = [...select.options].find((o) => re.test(o.textContent.trim()));
  if (opt) { select.value = opt.value; select.dispatchEvent(new Event('change', { bubbles: true })); }
  textarea.value = code;
  try { window.ace?.edit('editor')?.setValue(code, 1); } catch { /* plain textarea mode */ }
  textarea.scrollIntoView({ block: 'center' });
  return true;
}
