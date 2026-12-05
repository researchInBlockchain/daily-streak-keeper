// CodeChef. Its streak counts any practice submission on a day (India time), so each day
// this picks the easiest practice problem you haven't attempted and solves it, preferring
// the official editorial's code. Endpoints are the ones the CodeChef pages call.
import { sleep, decodeEntities } from './lib.js';

const CC = 'https://www.codechef.com';

// CodeChef language ids, from its /api/ide/PRACTICE/languages/<problem> list.
export const CC_LANG = { python3: 116, cpp: 42, golang: 114, java: 10, c: 11, javascript: 56, typescript: 35, csharp: 27, kotlin: 47, rust: 93 };

// editorial <code class="lang-..."> -> our language slug
const EDITORIAL_LANG = { python: 'python3', py: 'python3', cpp: 'cpp', 'c++': 'cpp', java: 'java', c: 'c' };

export class CodeChef {
  constructor(transport) {
    this.t = transport;
  }

  async call(path, opts = {}) {
    const r = await this.t(CC + path, opts);
    if (r.status === 401 || r.status === 403) throw new Error('CodeChef refused the request - are you logged in?');
    if (r.status >= 400 || r.json == null) throw new Error(`CodeChef returned HTTP ${r.status} for ${path.split('?')[0]}`);
    return r.json;
  }

  async whoami() {
    const j = await this.call('/api/user/me');
    return j.user?.username ? { username: j.user.username } : null;
  }

  async today() {
    // Already practised today (by you or an earlier run): the streak is safe.
    const b = await this.call('/api/user/badges/progress');
    if (b.badgesData?.streakUpdatedToday) {
      return { date: null, solved: true, problem: { id: '', title: 'Practised today', slug: '', difficulty: '', link: `${CC}/practice` } };
    }
    const q = await this.pickProblem();
    return {
      date: null,
      problem: { id: q.questionFrontendId, title: q.title, slug: q.questionFrontendId, difficulty: q.difficulty, link: `${CC}/problems/${q.questionFrontendId}` },
      solved: false,
      q,
    };
  }

  // Easiest practice problems first; the first one you haven't attempted.
  // shortcut: scans at most 5 pages of 20 (rating order); a long-time user who solved
  // all of those gets "nothing found" - raise the cap or start from a higher rating then.
  async pickProblem() {
    for (let page = 0; page < 5; page++) {
      const list = await this.call(`/api/list/problems?page=${page}&limit=20&sort_by=difficulty_rating&sort_order=asc&search=&start_rating=0&end_rating=5000&topic=&tags=&group=all`);
      for (const item of list.data ?? []) {
        const d = await this.call(`/api/contests/PRACTICE/problems/${encodeURIComponent(item.code)}`);
        if (d.problem_status !== 'unattempted') continue;
        const c = d.problemComponents ?? {};
        const samples = (c.sampleTestCases ?? []).filter((t) => !t.isDeleted)
          .map((t, i) => `Example ${i + 1}\nInput:\n${t.input}\nOutput:\n${t.output}`).join('\n\n');
        return {
          site: 'CodeChef', stdio: true, questionFrontendId: item.code, title: d.problem_name,
          difficulty: `rating ${item.difficulty_rating}`,
          content: [c.statement, `Input format:\n${c.inputFormat ?? ''}`, `Output format:\n${c.outputFormat ?? ''}`,
            `Constraints:\n${c.constraints ?? ''}`, samples].join('\n\n'),
          editorial: d.text_editorial_body ?? '',
        };
      }
    }
    throw new Error('No unattempted easy CodeChef practice problem found.');
  }

  // The official editorial's code blocks, your language first.
  async *known(q, lang) {
    const blocks = editorialCode(q.editorial).filter((b) => CC_LANG[b.lang]);
    blocks.sort((a, b) => (b.lang === lang) - (a.lang === lang));
    for (const [i, b] of blocks.entries()) yield { source: `editorial:${b.lang}${i ? `#${i + 1}` : ''}`, code: b.code, lang: b.lang };
  }

  async csrf() {
    const r = await this.t(`${CC}/ide`, {});
    const m = r.text.match(/csrfToken\s*=\s*["']([^"']+)/);
    if (!m) throw new Error('Could not read CodeChef\'s security token - are you logged in?');
    return m[1];
  }

  // No pre-run: any submission keeps the CodeChef streak, and wrong practice submissions cost nothing.
  async submit(q, lang, code) {
    if (!CC_LANG[lang]) return { ok: false, stop: true, feedback: `CodeChef: language ${lang} is not supported here.` };
    const headers = { 'x-csrf-token': await this.csrf(), 'X-Requested-With': 'XMLHttpRequest' };
    const form = { sourceCode: code, language: String(CC_LANG[lang]), problemCode: q.questionFrontendId, contestCode: 'PRACTICE' };
    const j = await this.call('/api/ide/submit', { method: 'POST', form, headers });
    if (j.status === 'error' || !j.upid) return { ok: false, stop: true, feedback: `CodeChef: ${j.message ?? 'submission refused'}` };
    for (let i = 0; i < 40; i++) {
      await sleep(3000);
      const r = await this.call(`/api/ide/submit?solution_id=${encodeURIComponent(j.upid)}`, { headers });
      if (['wait', 'pending', 'running', 'compiling'].includes(r.result_code)) continue;
      if (r.result_code === 'accepted') return { ok: true, runtime: r.time ? `${r.time} s` : '' };
      return { ok: false, feedback: `CodeChef verdict: ${r.result_code}${r.result_description ? `\n${r.result_description}` : ''}` };
    }
    throw new Error('Timed out waiting for the CodeChef judge');
  }
}

// Exported for tests.
export function editorialCode(html = '') {
  const out = [];
  for (const m of html.matchAll(/<code(?: class="lang-([\w+#-]+)")?>([\s\S]*?)<\/code>/g)) {
    const code = decodeEntities(m[2]).trim();
    if (code.split('\n').length < 2) continue; // inline code, not a program
    let lang = EDITORIAL_LANG[(m[1] ?? '').toLowerCase()];
    if (!lang) lang = /#include/.test(code) ? 'cpp' : /public static void main/.test(code) ? 'java' : 'python3';
    out.push({ lang, code });
  }
  return out;
}
