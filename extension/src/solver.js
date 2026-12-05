// The solving pipeline, independent of chrome.* so it can be tested in Node.
//
//   1. known solutions (site-specific: doocs/leetcode, CodeChef editorials) -> test -> submit
//   2. (optional) AI writes one -> test -> submit
//      and every failure is fed back to the AI to fix, a few rounds at most.
//
// `judge` is a site client:
//   runTests(q, lang, code) -> {ok, feedback}             optional: sites without it skip straight to submit
//   submit(q, lang, code)   -> {ok, feedback, runtime, memory}   optional: without it the result is "ready"
// `known()` yields {source, code, lang?} candidates (lang defaults to settings.language).
//
// With settings.autoSubmit = false (or no judge.submit) it stops once a candidate passes
// the tests and returns status "ready" so the user can submit with one click.
import { buildPrompt, extractCode, firstLine } from './lib.js';
import { chat as defaultChat } from './ai.js';

export async function solve({ judge, q, settings, known = async function* () {}, chat = defaultChat, log = () => {} }) {
  const lang = settings.language;
  const snippet = q.codeSnippets?.find((s) => s.langSlug === lang)?.code;
  if (!snippet && !q.stdio) return { status: 'failed', message: `This problem has no ${lang} starter code.` };

  let submissionsLeft = settings.maxSubmissions;

  async function attempt(code, codeLang) {
    if (judge.runTests) {
      const run = await judge.runTests(q, codeLang, code);
      if (!run.ok) return run;
    }
    if (!settings.autoSubmit || !judge.submit) return { ok: true, ready: true };
    if (submissionsLeft <= 0) return { ok: false, stop: true, feedback: 'Daily submission limit reached.' };
    submissionsLeft--;
    return judge.submit(q, codeLang, code);
  }

  const done = (r, code, codeLang, source) =>
    r.ready
      ? {
          status: 'ready', code, lang: codeLang, source,
          message: judge.runTests ? 'Passed the example tests. Waiting for you to submit.' : 'Solution ready. Waiting for you to submit.',
        }
      : {
          status: 'accepted', code, lang: codeLang, source, runtime: r.runtime ?? '', memory: r.memory ?? '',
          message: r.runtime ? `Accepted (${r.runtime}${r.memory ? `, ${r.memory}` : ''}).` : 'Accepted.',
        };

  let lastFeedback = '';

  if (settings.useRepo) {
    let any = false;
    for await (const k of known()) {
      any = true;
      const codeLang = k.lang ?? lang;
      await log('info', `Trying known solution (${k.source}).`);
      const r = await attempt(k.code, codeLang);
      if (r.ok) return done(r, k.code, codeLang, k.source);
      lastFeedback = r.feedback;
      await log('warn', `${k.source} did not pass: ${firstLine(r.feedback)}`);
      if (r.stop) return { status: 'failed', message: r.feedback };
    }
    if (!any) await log('info', 'No known solution for this problem.');
  }

  if (settings.useAI && settings.ai?.apiKey) {
    const source = `ai:${settings.ai.provider}`;
    const messages = [{ role: 'user', content: buildPrompt(q, lang, snippet) }];
    for (let i = 1; i <= settings.maxAIAttempts; i++) {
      await log('info', `Asking the AI for a solution (attempt ${i}).`);
      let reply;
      try {
        reply = await chat(settings.ai, messages);
      } catch (e) {
        await log('error', `AI request failed: ${e.message}`);
        lastFeedback = e.message;
        break;
      }
      const code = extractCode(reply);
      messages.push({ role: 'assistant', content: '```' + lang + '\n' + code + '\n```' });
      const r = await attempt(code, lang);
      if (r.ok) return done(r, code, lang, source);
      lastFeedback = r.feedback;
      await log('warn', `AI attempt ${i} did not pass: ${firstLine(r.feedback)}`);
      if (r.stop) break;
      messages.push({
        role: 'user',
        content: `Your solution failed.\n${r.feedback}\n\nFix it. Reply with ONLY the complete corrected code in a single fenced code block.`,
      });
    }
  } else if (settings.useAI) {
    await log('warn', 'AI backup is on but no API key is set.');
  }

  const hint = settings.useAI && settings.ai?.apiKey
    ? 'Neither a known solution nor the AI passed.'
    : 'No working known solution today. Turn on the free AI backup in settings to cover days like this.';
  return { status: 'failed', message: lastFeedback ? `${hint}\nLast error: ${firstLine(lastFeedback)}` : hint };
}
