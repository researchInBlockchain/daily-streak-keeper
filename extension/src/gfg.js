// GeeksforGeeks Problem of the Day, over the same kind of transport as leetcode.js
// (requests run inside a geeksforgeeks.org tab, so your login cookies go along).
// Endpoints are the ones the GFG practice page itself calls.
import { sleep, htmlToText } from './lib.js';

const API = 'https://practiceapi.geeksforgeeks.org/api';
const SUBMIT_API = 'https://practiceapiorigin.geeksforgeeks.org/api/latest';

export class GFG {
  constructor(transport) {
    this.t = transport;
  }

  async call(url, opts = {}) {
    const r = await this.t(url, opts);
    if (r.status === 401 || r.status === 403) throw new Error('GeeksforGeeks refused the request - are you logged in?');
    if (r.status >= 400 || r.json == null) throw new Error(`GeeksforGeeks returned HTTP ${r.status} for ${new URL(url).pathname}`);
    return r.json;
  }

  async potd() {
    const p = await this.call(`${API}/vr/problems-of-day/problem/today/`);
    return { p, slug: new URL(p.problem_url).pathname.split('/')[2] };
  }

  async whoami() {
    const { slug } = await this.potd();
    const j = await this.call(`${API}/latest/problems/${slug}/metainfo/`);
    return j.results?.is_user_login ? { username: '' } : null;
  }

  async today() {
    const { p, slug } = await this.potd();
    const d = (await this.call(`${API}/latest/problems/${slug}/`)).results;
    const funcs = d.extra?.initial_user_func ?? {};
    return {
      date: p.date.slice(0, 10),
      problem: { id: String(d.id), title: d.problem_name, slug, difficulty: p.difficulty, link: p.problem_url },
      solved: !!p.is_solved,
      q: {
        site: 'GeeksforGeeks', questionFrontendId: String(d.id), title: d.problem_name, slug, difficulty: p.difficulty,
        content: d.problem_question,
        codeSnippets: Object.entries(funcs).map(([langSlug, f]) => ({ langSlug, code: f.user_code })),
      },
    };
  }

  // No pre-run: GFG's "Compile & Run" needs its own expected-output job; a wrong submit only lowers accuracy.
  async submit(q, lang, code) {
    const form = { source: 'https://practice.geeksforgeeks.org', request_type: 'solutionCheck', userCode: code, language: lang };
    const j = await this.call(`${SUBMIT_API}/problems/${q.slug}/submit/compile/`, { method: 'POST', form });
    if (j.errorMessage) return { ok: false, feedback: j.errorMessage };
    const subId = j.results?.submission_id ?? j.submission_id;
    if (!subId) throw new Error('GeeksforGeeks did not accept the submission');
    for (let i = 0; i < 40; i++) {
      await sleep(i < 5 ? 1500 : 3000);
      const r = await this.call(`${SUBMIT_API}/problems/submission/submit/result/`, {
        method: 'POST', form: { sub_id: subId, sub_type: 'solutionCheck', pid: q.questionFrontendId },
      });
      // same stop rule as the GFG page: final status, or judged and not correct
      if (['SUCCESS', 'FAILED'].includes(r.status) || (r.status === 'calculated' && r.view_mode !== 'correct')) {
        return describe(r);
      }
    }
    throw new Error('Timed out waiting for the GeeksforGeeks judge');
  }
}

export function describe(r) {
  const m = r.message ?? {};
  const passed = `${Math.min(r.test_cases_processed ?? 0, r.total_test_cases ?? 0)}/${r.total_test_cases ?? 0} tests passed`;
  switch (r.view_mode) {
    case 'correct': return { ok: true, runtime: m.execution_time != null ? `${m.execution_time} s` : '' };
    case 'wrong_p': return { ok: false, feedback: `Wrong Answer (${passed}).\nInput:\n${m.file_input ?? ''}\nExpected: ${m.file_output ?? ''}\nYour output: ${m.code_output ?? ''}` };
    case 'wrong_cp': return { ok: false, feedback: 'Wrong Answer: possibly incorrect for multiple test cases in one run.' };
    case 'compilation': return { ok: false, feedback: `Compile Error:\n${htmlToText(m.error ?? '')}` };
    case 'runtime': return { ok: false, feedback: `Runtime Error:\n${htmlToText(m.error ?? '')}` };
    case 'optimize': return { ok: false, feedback: 'Time Limit Exceeded: make it faster.' };
    default: return { ok: false, feedback: `GeeksforGeeks result: ${r.status} ${r.view_mode ?? ''}`.trim() };
  }
}
