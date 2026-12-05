import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  htmlToText, extractCode, doocsUrls, describeFailure, utcDate, istDate, decodeEntities, buildPrompt,
} from '../extension/src/lib.js';
import { editorialCode } from '../extension/src/codechef.js';
import { describe as gfgDescribe } from '../extension/src/gfg.js';
import { statementText, submitUrl } from '../extension/src/codeforces.js';

test('htmlToText keeps superscripts and decodes entities', () => {
  assert.equal(htmlToText('<p>1 &lt;= n &lt;= 10<sup>5</sup></p>'), '1 <= n <= 10^5');
  assert.equal(htmlToText('<ul><li>a</li><li>b</li></ul>'), '- a\n- b');
  assert.equal(decodeEntities('&#39;x&#x27;&nbsp;'), "'x' ");
});

test('extractCode prefers the fenced block with the solution', () => {
  const reply = 'Idea:\n```text\nO(n)\n```\nCode:\n```python3\nclass Solution:\n    def f(self):\n        return 1\n```\nDone.';
  assert.equal(extractCode(reply), 'class Solution:\n    def f(self):\n        return 1');
  assert.equal(extractCode('class Solution: pass'), 'class Solution: pass');
});

test('doocsUrls builds the repository path', () => {
  const urls = doocsUrls({ questionFrontendId: '2911', title: 'Minimum Changes to Make K Semi-palindromes' }, 'python3');
  assert.equal(urls.length, 3);
  assert.equal(urls[0],
    'https://cdn.jsdelivr.net/gh/doocs/leetcode@main/solution/2900-2999/2911.Minimum%20Changes%20to%20Make%20K%20Semi-palindromes/Solution.py');
  assert.ok(urls[1].endsWith('/Solution2.py'));
  assert.ok(doocsUrls({ questionFrontendId: '7', title: 'Reverse Integer' }, 'cpp')[0]
    .includes('/solution/0000-0099/0007.Reverse%20Integer/Solution.cpp'));
  assert.deepEqual(doocsUrls({ questionFrontendId: 'LCP 1', title: 'x' }, 'python3'), []);
});

test('describeFailure covers run results and submissions', () => {
  assert.match(describeFailure({ status_msg: 'Wrong Answer', code_answer: ['1'], expected_code_answer: ['2'] }, '"a"'),
    /example tests[\s\S]*Expected: \["2"\][\s\S]*Your output: \["1"\]/);
  assert.match(describeFailure({ status_msg: 'Wrong Answer', total_correct: 5, total_testcases: 9, last_testcase: '[1]', expected_output: '2', code_output: '1' }),
    /5\/9 tests passed/);
  assert.match(describeFailure({ full_compile_error: 'line 3: oops' }), /^Compile Error/);
});

test('utcDate and buildPrompt', () => {
  assert.equal(utcDate(new Date('2026-11-17T23:30:00-05:00')), '2026-11-18');
  const p = buildPrompt({ questionFrontendId: '1', title: 'Two Sum', difficulty: 'Easy', content: '<p>Find two</p>' }, 'python3', 'class Solution: ...');
  assert.match(p, /Two Sum \(Easy\)[\s\S]*Find two[\s\S]*```python3\nclass Solution: \.\.\.\n```/);
});

test('istDate rolls over at 18:30 UTC; stdio prompt has no starter code', () => {
  assert.equal(istDate(new Date('2026-12-05T18:29:00Z')), '2026-12-05');
  assert.equal(istDate(new Date('2026-12-05T18:31:00Z')), '2026-12-06');
  const p = buildPrompt({ site: 'CodeChef', stdio: true, questionFrontendId: 'NYRES', title: 'NY', difficulty: 'rating 19', content: 'Read X' }, 'cpp');
  assert.match(p, /^Solve CodeChef problem NYRES/);
  assert.match(p, /standard input/);
  assert.doesNotMatch(p, /starter code/);
});

test('editorialCode pulls program blocks out of a CodeChef editorial', () => {
  const html = '<p>use <code>x</code></p><details><pre><code class="lang-python">x = int(input())\nprint(31*x)\n</code></pre></details>' +
    '<pre><code>#include &lt;bits/stdc++.h&gt;\nint main(){}\n</code></pre>';
  assert.deepEqual(editorialCode(html), [
    { lang: 'python3', code: 'x = int(input())\nprint(31*x)' },
    { lang: 'cpp', code: '#include <bits/stdc++.h>\nint main(){}' },
  ]);
});

test('GFG results map to ok / feedback', () => {
  assert.deepEqual(gfgDescribe({ view_mode: 'correct', message: { execution_time: '0.4' } }), { ok: true, runtime: '0.4 s' });
  const wrong = gfgDescribe({ view_mode: 'wrong_p', test_cases_processed: 3, total_test_cases: 10, message: { file_input: '1', file_output: '2', code_output: '3' } });
  assert.equal(wrong.ok, false);
  assert.match(wrong.feedback, /3\/10 tests passed[\s\S]*Expected: 2[\s\S]*Your output: 3/);
});

test('Codeforces statement text and submit URL', () => {
  const html = '<div class="problem-statement"><p>Sum $$$a+b$$$.</p><div class="input"><div class="title">Input</div><pre><div class="test-example-line test-example-line-even">1 2</div></pre></div></div>';
  const t = statementText(html);
  assert.match(t, /Sum a\+b\./);
  assert.match(t, /Input:\n\s*1 2/);
  assert.equal(submitUrl({ slug: '2292/A' }), 'https://codeforces.com/contest/2292/submit/A');
});
