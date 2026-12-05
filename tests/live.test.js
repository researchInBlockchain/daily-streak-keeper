// Talks to the real public endpoints (no login): today's problem + its known solution.
// Run with: npm run test:live
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LeetCode } from '../extension/src/leetcode.js';
import { doocsUrls } from '../extension/src/lib.js';
import { GFG } from '../extension/src/gfg.js';
import { CodeChef } from '../extension/src/codechef.js';
import { Codeforces } from '../extension/src/codeforces.js';

// Plain fetch for the other sites (absolute URLs, no login).
const plain = async (url, { method = 'GET', form, headers = {} } = {}) => {
  let body;
  if (form) { body = new FormData(); for (const [k, v] of Object.entries(form)) body.append(k, v); }
  const r = await fetch(url, { method, body, headers: { 'User-Agent': 'Mozilla/5.0', ...headers } });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
};

// Node can set the Referer header that the browser sets automatically inside a leetcode.com tab.
const nodeTransport = async (path, { method = 'GET', body } = {}) => {
  const r = await fetch(`https://leetcode.com${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Referer: 'https://leetcode.com/robots.txt', 'User-Agent': 'Mozilla/5.0' },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
};

test('fetches the daily problem and a known solution', async () => {
  const lc = new LeetCode(nodeTransport);
  assert.equal(await lc.whoami(), null);
  const daily = await lc.dailyRaw();
  assert.match(daily.date, /^\d{4}-\d{2}-\d{2}$/);
  const q = daily.question;
  assert.ok(q.codeSnippets.some((s) => s.langSlug === 'python3'));
  const [url] = doocsUrls(q, 'python3');
  const r = await fetch(url);
  console.log(`  ${daily.date}: ${q.questionFrontendId}. ${q.title} -> known solution HTTP ${r.status}`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /class Solution/);
});

test('GeeksforGeeks: problem of the day with starter code, logged out', async () => {
  const gfg = new GFG(plain);
  assert.equal(await gfg.whoami(), null);
  const d = await gfg.today();
  console.log(`  GFG ${d.date}: ${d.problem.title} [${d.problem.difficulty}]`);
  assert.match(d.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(d.q.codeSnippets.some((c) => c.langSlug === 'python3' && /class Solution/.test(c.code)));
  assert.ok(d.q.content.length > 50);
});

test('CodeChef: easiest unattempted practice problem and its editorial code, logged out', async () => {
  const cc = new CodeChef(plain);
  assert.equal(await cc.whoami(), null);
  const q = await cc.pickProblem(); // today() first asks "practised today?", which needs a login
  const known = [];
  for await (const k of cc.known(q, 'python3')) known.push(k);
  console.log(`  CodeChef: ${q.questionFrontendId} ${q.title} (${q.difficulty}), editorial blocks: ${known.map((k) => k.lang).join(', ') || 'none'}`);
  assert.match(q.content, /Example 1/);
  assert.ok(known.length > 0);
});

test('Codeforces: API reachable and has 800-rated problems', async () => {
  const cf = new Codeforces(plain);
  const { problems } = await cf.api('problemset.problems');
  const easy = problems.filter((p) => p.rating === 800);
  console.log(`  Codeforces: ${easy.length} problems rated 800, newest ${easy[0].contestId}${easy[0].index} ${easy[0].name}`);
  assert.ok(easy.length > 100);
});
