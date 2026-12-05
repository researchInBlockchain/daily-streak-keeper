// The sites the extension keeps a streak on. Each client takes a transport and implements
// whoami() and today(me); see solver.js for the judge methods.
import { utcDate, istDate, localDate } from './lib.js';
import { LeetCode } from './leetcode.js';
import { GFG } from './gfg.js';
import { CodeChef } from './codechef.js';
import { Codeforces } from './codeforces.js';

export const SITES = {
  leetcode: {
    name: 'LeetCode', Client: LeetCode, date: utcDate,
    origins: ['https://leetcode.com/*'],
    home: 'https://leetcode.com', helper: ['https://leetcode.com/robots.txt', 'https://leetcode.com/problemset/'],
    loginUrl: 'https://leetcode.com/accounts/login/', sessionCookie: { url: 'https://leetcode.com', name: 'LEETCODE_SESSION' },
    csrfCookie: { url: 'https://leetcode.com', name: 'csrftoken', header: 'x-csrftoken' },
    what: 'the daily problem',
  },
  gfg: {
    name: 'GeeksforGeeks', Client: GFG, date: istDate,
    origins: ['https://*.geeksforgeeks.org/*'],
    home: 'https://www.geeksforgeeks.org', helper: ['https://www.geeksforgeeks.org/robots.txt'],
    loginUrl: 'https://auth.geeksforgeeks.org/',
    what: 'the Problem of the Day (needs the AI backup)',
  },
  codechef: {
    name: 'CodeChef', Client: CodeChef, date: istDate,
    origins: ['https://www.codechef.com/*'],
    home: 'https://www.codechef.com', helper: ['https://www.codechef.com/robots.txt'],
    loginUrl: 'https://www.codechef.com/login',
    what: 'an easy practice problem you haven\'t tried',
  },
  codeforces: {
    name: 'Codeforces', Client: Codeforces, date: localDate,
    origins: ['https://codeforces.com/*'],
    home: 'https://codeforces.com', helper: ['https://codeforces.com/robots.txt'],
    loginUrl: 'https://codeforces.com/enter',
    manualSubmit: true, // Cloudflare check before every submit: the user clicks Submit
    what: 'an easy unsolved problem; you click Submit',
  },
};

export const enabledSites = (settings) => Object.keys(SITES).filter((id) => settings.sites?.[id]);
