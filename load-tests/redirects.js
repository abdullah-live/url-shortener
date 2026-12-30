// k6 script: opens short links at a fixed rate. Started by run.mjs.
/* global __ENV */
import http from 'k6/http';
import { check } from 'k6';

const links = Number(__ENV.LINKS);
const rate = Number(__ENV.RATE);

export const options = {
  discardResponseBodies: true,
  // Never open the destinations. That would test other people's websites.
  maxRedirects: 0,
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  scenarios: {
    // A fixed rate, even if the server gets slow. Otherwise a slow server hides its own problem.
    clicks: {
      executor: 'constant-arrival-rate',
      rate,
      timeUnit: '1s',
      duration: `${__ENV.SECONDS}s`,
      preAllocatedVUs: 200,
      maxVUs: 600,
    },
  },
};

/** Must match the SQL in run.mjs. The numbers stay small enough to be exact in JavaScript. */
const codeOf = (number) => ((number * 1000000007) % 268435456).toString(16).padStart(7, '0');

export default function () {
  // A few links get most clicks: link 1 is twice as popular as link 2, and so on (Zipf).
  const rank = Math.floor(links ** Math.random());
  // Spreads the popular links over the whole table.
  const number = ((rank * 7919) % links) + 1;
  const response = http.get(`http://web/${codeOf(number)}`, {
    headers: { Host: 'go.localhost' },
    tags: { name: 'redirect' },
  });
  check(response, { redirects: (answer) => answer.status === 302 });
}

export function handleSummary({ metrics }) {
  const time = metrics.http_req_waiting.values;
  const checks = metrics.checks?.values ?? { passes: 0, fails: 0 };
  return {
    stdout: JSON.stringify({
      requests: metrics.http_reqs.values.count,
      perSecond: metrics.http_reqs.values.rate,
      failed: checks.fails,
      notSent: metrics.dropped_iterations?.values.count ?? 0,
      median: time.med,
      p95: time['p(95)'],
      p99: time['p(99)'],
      max: time.max,
    }),
  };
}
