# Daily Streak Keeper

A Chrome / Edge extension that keeps your daily coding streak on **LeetCode, GeeksforGeeks, CodeChef and Codeforces**. While your browser is open, it picks each site's problem for the day, finds a working solution and submits it. It needs no server, no password and no paid API.

| Site | Problem it picks | Where the solution comes from | Submits |
|---|---|---|---|
| LeetCode | Daily problem | [doocs/leetcode](https://github.com/doocs/leetcode), then the AI | Automatically, after the example tests pass |
| GeeksforGeeks | Problem of the Day | The AI (needs a free key) | Automatically; failures go back to the AI |
| CodeChef | Easiest practice problem you haven't tried (its streak counts any practice submission); skipped if you already practised today | The official editorial's code, then the AI | Automatically |
| Codeforces | Newest unsolved 800-rated problem (there is no daily problem) | The AI (needs a free key) | **You** click Submit: Codeforces shows a Cloudflare check before every submit, so the extension opens the submit page with the code filled in |

**Website & download:** https://researchinblockchain.github.io/daily-streak-keeper/

<img src="docs/img/popup-accepted.png" width="300" alt="Popup: today's problem solved, 7-day streak">

## Features

- **Hands-off.** It checks every 20 minutes, at browser start-up, when the laptop wakes or comes back online, and right after you log in. Once today's problem is solved, every later check stops immediately.
- **Known solutions first.** LeetCode: the open-source [doocs/leetcode](https://github.com/doocs/leetcode) collection (through the jsDelivr CDN). CodeChef: the official editorial's code.
- **Free AI backup.** Google Gemini, Groq or OpenRouter (with your own free key) writes a solution when no known one works. Needed for GeeksforGeeks and Codeforces. Failed tests are fed back to the AI to fix.
- **Safe submits.** Every candidate must pass the example tests before it's submitted, with at most N submissions per day.
- **Two modes:** *Automatically*, or *Ask me first* (you read the code and click Submit).
- **Guided UI:** a popup with one card per site (status and a 7-day strip), and a dashboard with a setup guide (turn sites on, log in), how-it-works, history, settings and activity log.
- **Private.** Everything stays in `chrome.storage.local`, and there is no analytics.

## Install (developer mode)

1. Download **[daily-streak-keeper.zip](https://github.com/researchInBlockchain/daily-streak-keeper/releases/latest/download/daily-streak-keeper.zip)** and unzip it somewhere permanent. (Or clone this repo and use the `extension/` folder.)
2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder (the one containing `manifest.json`).
4. The setup guide opens. Turn on the sites you want, log in to them in the same browser, add a free AI key if you use GeeksforGeeks or Codeforces, and click **Solve today's problems now**.

## How it works

```
alarm / startup / wake / online / login
        │
        ▼  (for each site you turned on: LeetCode shown, the others follow the same steps)
 already solved today? ── yes ──► stop
        │ no
        ▼
 open a background leetcode.com tab (LeetCode only accepts requests from its own pages)
        │
        ├─ who am I? (logged in?)        ── no ──► "Log in" notification, retry after login
        ├─ today's daily problem (GraphQL)
        ├─ already solved by you?         ── yes ──► done
        ▼
 candidate = doocs/leetcode solution  ─┐
            or AI-written solution    ─┤──► run example tests ──► submit ──► Accepted ✓
            (AI gets failures to fix) ─┘
        │
        ▼
 close tab · save result · notification
```

| File | Role |
|---|---|
| `extension/src/background.js` | Service worker: decides *when* to run |
| `extension/src/agent.js` | Orchestration, storage, background-tab transport, notifications |
| `extension/src/solver.js` | Solving pipeline (no browser APIs, so it's testable in Node) |
| `extension/src/sites.js` | The site list: names, permissions, login pages, day boundaries |
| `extension/src/leetcode.js` | LeetCode client (GraphQL, run, submit, judge polling) |
| `extension/src/gfg.js` · `codechef.js` · `codeforces.js` | The other site clients (same interface: `whoami`, `today`, `known`, `submit`) |
| `extension/src/ai.js` | Gemini / Groq / OpenRouter |
| `extension/src/lib.js` | Pure helpers |
| `extension/ui/` | Popup and dashboard |

## Development

```bash
npm test
```
```bash
npm run test:live
```
`npm test` runs the unit tests. `npm run test:live` checks the public endpoints of all four sites with no login: today's LeetCode problem and its known solution, the GFG Problem of the Day, CodeChef's easiest practice problem and its editorial code, and the Codeforces problem list.

Build the zip for the Chrome Web Store:

```bash
python scripts/package.py
```

Regenerate icons with `python scripts/make_icons.py` (needs Pillow).

## Publishing to stores

- **Microsoft Edge Add-ons (free):** follow [`store/edge/SUBMIT.md`](store/edge/SUBMIT.md). The listing text, reviewer notes, logo, promo tiles and 1280×800 screenshots are all in [`store/edge/`](store/edge/). Regenerate the images with `python scripts/make_store_images.py` (run from `scripts/`).
- **Chrome Web Store (US$5 one-time fee):** upload `dist/daily-streak-keeper-<version>.zip`, use [`store/listing.md`](store/listing.md) for the listing and privacy tabs, and link the privacy policy at https://researchinblockchain.github.io/daily-streak-keeper/privacy.html. The images in `store/edge/` work there too.

## Also in this repo

[`python-agent/`](python-agent/) is the earlier Windows version: a Python script started by Task Scheduler whenever the laptop connects to a network. It runs even when the browser is closed.

## Disclaimer

Not affiliated with or endorsed by LeetCode, GeeksforGeeks, CodeChef or Codeforces. Automated submissions may conflict with these sites' terms of service; use it on your own accounts at your own risk. Solutions from doocs/leetcode are written by its contributors (CC BY-SA 4.0). This tool keeps a streak; it doesn't teach you algorithms.

## License

MIT

## Releasing a new version

1. Bump `version` in `extension/manifest.json`.
2. Run `python scripts/package.py`.
3. Run `gh release create vX.Y.Z dist/daily-streak-keeper.zip dist/daily-streak-keeper-X.Y.Z.zip`. The website's Download button always points to the latest release's `daily-streak-keeper.zip`.

Website: `docs/`, served by GitHub Pages. Screenshots: serve the repo root (`python -m http.server`), open `scripts/screens/harness.html?page=dashboard` (or `page=popup`, `state=ready|pending`) and capture it.
