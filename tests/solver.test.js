// The solving pipeline against a fake LeetCode judge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../extension/src/solver.js';
import { DEFAULT_SETTINGS } from '../extension/src/lib.js';

const q = {
  questionId: '1', questionFrontendId: '1', title: 'Two Sum', titleSlug: 'two-sum', difficulty: 'Easy',
  content: '<p>Add.</p>', exampleTestcases: '[2,7]\n9',
  codeSnippets: [{ langSlug: 'python3', code: 'class Solution:\n    def twoSum(self): pass' }],
};

// Accepts code containing "GOOD"; "EXAMPLES_ONLY" passes the examples but fails the full submit.
function fakeJudge({ withRun = true } = {}) {
  const calls = { run: 0, submit: 0, langs: [] };
  const judge = {
    async submit(_q, lang, code) {
      calls.submit++;
      calls.langs.push(lang);
      return code.includes('GOOD') ? { ok: true, runtime: '40 ms', memory: '17 MB' } : { ok: false, feedback: 'Wrong Answer (3/50)' };
    },
  };
  if (withRun) {
    judge.runTests = async (_q, _l, code) => {
      calls.run++;
      return /GOOD|EXAMPLES_ONLY/.test(code) ? { ok: true } : { ok: false, feedback: 'Wrong Answer on the examples' };
    };
  }
  return { calls, judge, lc: judge };
}

// known() from a list of candidate codes
const knownOf = (...codes) => async function* () {
  for (const [i, code] of codes.entries()) yield { source: `repo:Solution${i || ''}.py`, code };
};

const settings = (over = {}) => ({ ...DEFAULT_SETTINGS, ...over, ai: { ...DEFAULT_SETTINGS.ai, ...(over.ai ?? {}) } });

test('known solution that works is submitted', async () => {
  const { lc, calls } = fakeJudge();
  const r = await solve({ judge: lc, q, settings: settings(), known: knownOf('# GOOD') });
  assert.equal(r.status, 'accepted');
  assert.equal(r.source, 'repo:Solution.py');
  assert.equal(r.runtime, '40 ms');
  assert.deepEqual(calls, { run: 1, submit: 1, langs: ['python3'] });
});

test('"ask me first" stops after the example tests', async () => {
  const { lc, calls } = fakeJudge();
  const r = await solve({ judge: lc, q, settings: settings({ autoSubmit: false }), known: knownOf('# GOOD') });
  assert.equal(r.status, 'ready');
  assert.equal(calls.submit, 0);
});

test('bad known solutions fall through to the AI, which gets feedback and fixes it', async () => {
  const { lc } = fakeJudge();
  const seen = [];
  const chat = async (_ai, messages) => {
    seen.push(messages.length);
    return seen.length === 1 ? '```python3\nclass Solution: # BAD\n```' : '```python3\nclass Solution: # GOOD\n```';
  };
  const r = await solve({ judge: lc, q, settings: settings({ useAI: true, ai: { apiKey: 'k' } }), known: knownOf('# BAD'), chat });
  assert.equal(r.status, 'accepted');
  assert.equal(r.source, 'ai:gemini');
  assert.deepEqual(seen, [1, 3]); // 2nd call carries: prompt, previous answer, failure feedback
});

test('submission budget is respected', async () => {
  const { lc, calls } = fakeJudge();
  const chat = async () => '```python3\nclass Solution: # EXAMPLES_ONLY\n```';
  const r = await solve({
    judge: lc, q, settings: settings({ useRepo: false, useAI: true, ai: { apiKey: 'k' }, maxSubmissions: 2, maxAIAttempts: 5 }),
    chat,
  });
  assert.equal(r.status, 'failed');
  assert.equal(calls.submit, 2);
});

test('no known solution and no AI explains how to fix it', async () => {
  const { lc } = fakeJudge();
  const r = await solve({ judge: lc, q, settings: settings() });
  assert.equal(r.status, 'failed');
  assert.match(r.message, /Turn on the free AI backup/);
});

test('missing language template fails clearly', async () => {
  const { lc } = fakeJudge();
  const r = await solve({ judge: lc, q, settings: settings({ language: 'rust' }), known: knownOf('# GOOD') });
  assert.equal(r.status, 'failed');
  assert.match(r.message, /no rust starter code/);
});

test('stdin/stdout site without a run step submits directly, in the candidate\'s own language', async () => {
  const { judge, calls } = fakeJudge({ withRun: false });
  const stdioQ = { site: 'CodeChef', stdio: true, questionFrontendId: 'NYRES', title: 'New Year', difficulty: 'rating 19', content: 'x' };
  const known = async function* () { yield { source: 'editorial:cpp', code: '// GOOD', lang: 'cpp' }; };
  const r = await solve({ judge, q: stdioQ, settings: settings(), known });
  assert.equal(r.status, 'accepted');
  assert.equal(r.lang, 'cpp');
  assert.deepEqual(calls.langs, ['cpp']);
});

test('site without submit (Codeforces) stops at "ready" with the AI\'s code', async () => {
  const chat = async () => '```python3\nprint(input())\n```';
  const q2 = { site: 'Codeforces', stdio: true, questionFrontendId: '1A', title: 'T', difficulty: 'rating 800', content: 'x' };
  const r = await solve({ judge: {}, q: q2, settings: settings({ useAI: true, ai: { apiKey: 'k' } }), chat });
  assert.equal(r.status, 'ready');
  assert.equal(r.code, 'print(input())');
});
