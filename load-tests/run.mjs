// Load tests against a separate copy of the system, with its own data.
//   node load-tests/run.mjs start [links]                 starts it and creates test links
//   node load-tests/run.mjs test <name> [rate] [seconds]  measures, see `tests` below
//   node load-tests/run.mjs stop                          removes it and all its data
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { runDocker } from '../scripts/docker.mjs';

const PROJECT = 'url-shortener-load';
const STEP = 1_000_000;

async function docker(args, options) {
  const result = await runDocker(args, options);
  if (!result.ok) throw new Error(`Failed: docker ${args.slice(0, 6).join(' ')}`);
  return result.output;
}
// All requests come from one address, so the limits must be higher. The demo's sample statistics
// would disturb the counting. A comma is an empty list.
let env = {
  HTTP_PORT: '8081',
  RATE_LIMIT_FACTOR: '100000',
  DEMO_SITES: ',',
  API_COPIES: process.env.API_COPIES ?? '2',
};
const compose = (args, options) =>
  docker(['compose', '--progress', 'quiet', '-p', PROJECT, ...args], { env, ...options });
const up = () => compose(['up', '-d', '--wait', 'web', 'worker']);

const inPostgres = (sql) =>
  compose(['exec', '-T', 'postgres', 'psql', '-qAt', '-v', 'ON_ERROR_STOP=1'], {
    input: sql,
    quiet: true,
  });
const inRedis = (...args) =>
  compose(['exec', '-T', 'redis', 'redis-cli', ...args], { quiet: true });

async function start(links) {
  await up();
  await inPostgres(`
    INSERT INTO users (email, password_hash) VALUES ('load@example.com', 'none')
      ON CONFLICT DO NOTHING;
    TRUNCATE links, clicks, link_daily_stats RESTART IDENTITY;
    -- Creating the index at the end is much faster.
    DROP INDEX IF EXISTS links_code_key;`);
  for (let from = 1; from <= links; from += STEP) {
    const to = Math.min(from + STEP - 1, links);
    await inPostgres(`
      INSERT INTO links (code, user_id, destination_url, is_custom)
      SELECT lpad(to_hex((n * 1000000007) % 268435456), 7, '0'),
             (SELECT min(id) FROM users),
             'https://example.com/articles/' || md5(n::text) || '?source=newsletter&campaign=' || n,
             false
      FROM generate_series(${from}::bigint, ${to}::bigint) AS n;
      CHECKPOINT;`);
    const size = await inPostgres('SELECT pg_size_pretty(pg_database_size(current_database()))');
    console.log(`${to} links, database ${size}`);
  }
  await inPostgres(`
    CREATE UNIQUE INDEX links_code_key ON links (code);
    VACUUM (ANALYZE) links;
    CHECKPOINT;`);
  const sizes = await inPostgres(`
    SELECT 'table ' || pg_size_pretty(pg_table_size('links')) ||
           ', indexes ' || pg_size_pretty(pg_indexes_size('links'))`);
  console.log(sizes);
}

/** Several times, to also hit the moment between saving clicks and confirming them. */
async function killWorker() {
  for (let i = 0; i < 5; i++) {
    await compose(['kill', 'worker']);
    await up();
    await sleep(700);
  }
}

/** `warm`: the cache is filled first. `halfway` runs in the middle of the test. */
const tests = {
  limit: {},
  'no-cache': { cache: false },
  'warm-cache': { cache: true, warm: true },
  'empty-cache': { cache: true },
  'redis-down': { cache: true, warm: true, halfway: () => compose(['kill', 'redis']) },
  'api-killed': { cache: true, warm: true, halfway: () => docker(['kill', `${PROJECT}-api-1`]) },
  'worker-killed': { cache: true, warm: true, halfway: killWorker },
  'database-restart': {
    cache: true,
    warm: true,
    halfway: () => compose(['restart', 'postgres']),
  },
};

async function k6(links, rate, seconds) {
  const settings = { LINKS: links, RATE: rate, SECONDS: seconds };
  const output = await docker(
    [
      ...['run', '--rm', '-i', '--name', `${PROJECT}-k6`, '--network', `${PROJECT}_default`],
      ...Object.entries(settings).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
      ...['grafana/k6', 'run', '--quiet', '-'],
    ],
    { input: readFileSync(new URL('redirects.js', import.meta.url), 'utf8'), quiet: true },
  );
  return JSON.parse(output.slice(output.indexOf('{')));
}

async function counters() {
  const reads = await inPostgres(
    `SELECT idx_scan FROM pg_stat_user_indexes WHERE indexrelname = 'links_code_key'`,
  );
  const stats = await inRedis('INFO', 'stats');
  const read = (name) => Number(stats.match(new RegExp(`${name}:(\\d+)`))?.[1]);
  return { reads: Number(reads), hits: read('keyspace_hits'), misses: read('keyspace_misses') };
}

/** Adds up one metric of all API processes. */
async function fromApi(metric) {
  let sum = 0;
  for (let copy = 1; copy <= Number(env.API_COPIES); copy++) {
    const url = 'http://127.0.0.1:3000/metrics';
    const text = await docker(['exec', `${PROJECT}-api-${copy}`, 'wget', '-qO-', url], {
      quiet: true,
    });
    const line = text.split('\n').find((line) => line.startsWith(metric));
    sum += Number(line?.split(' ').at(-1) ?? 0);
  }
  return sum;
}
const REDIRECTS = 'http_request_seconds_count{kind="redirect",status="302"}';

/** Waits until the worker has saved everything, and returns the number of saved clicks. */
async function savedClicks() {
  // After a Redis problem, clicks can wait in the memory of the API for some seconds.
  while (
    (await fromApi('clicks_waiting_in_memory')) > 0 ||
    Number(await inRedis('XLEN', 'clicks')) > 0
  ) {
    await sleep(200);
  }
  const total = `SELECT coalesce(sum(clicks), 0) FROM link_daily_stats WHERE dimension = 'total'`;
  const [raw, counted] = (await inPostgres(`SELECT (SELECT count(*) FROM clicks), (${total})`))
    .split('|')
    .map(Number);
  if (raw !== counted) throw new Error(`${raw} clicks saved, but ${counted} counted`);
  return raw;
}

/** The processor time that each container has used so far, in seconds. */
async function cpuSeconds() {
  const names = (await compose(['ps', '--format', '{{.Name}}'], { quiet: true })).split(/\s+/);
  const read = async (name) => {
    const text = await docker(['exec', name, 'cat', '/sys/fs/cgroup/cpu.stat'], { quiet: true });
    return [name.slice(PROJECT.length + 1), Number(/usage_usec (\d+)/.exec(text)?.[1]) / 1e6];
  };
  return Object.fromEntries(await Promise.all(names.filter(Boolean).map(read)));
}

/** The average during the test. 100% is one full processor core. */
const cpuPercentOf = (before, after, seconds) =>
  Object.fromEntries(
    Object.entries(after).map(([name, used]) => {
      // A container that was started again counts from zero.
      const start = before[name] <= used ? before[name] : 0;
      return [name, Math.round((100 * (used - start)) / seconds)];
    }),
  );

async function measure(name, rate, seconds) {
  if (name === 'limit') return findLimit(rate, seconds);
  const test = tests[name];
  if (!test) throw new Error(`Choose a test: ${Object.keys(tests).join(', ')}`);
  env = { ...env, CACHE_ENABLED: String(test.cache) };
  await up();
  await inRedis('FLUSHALL');
  const links = Number(await inPostgres('SELECT max(id) FROM links'));

  // Not counted: the first requests are slow while Node.js prepares the code.
  await k6(links, rate, test.warm ? 20 : 10);
  // The last clicks need a moment to reach the queue.
  await sleep(2000);
  const clicksBefore = await savedClicks();
  if (!test.warm) await inRedis('FLUSHALL');

  const redirectsBefore = await fromApi(REDIRECTS);
  const cpuBefore = await cpuSeconds();
  const before = await counters();
  const [result, queueLength] = await Promise.all([
    k6(links, rate, seconds),
    sleep(seconds * 450).then(() => inRedis('XLEN', 'clicks')),
    test.halfway && sleep(seconds * 500).then(test.halfway),
  ]);
  if (test.halfway) await up();
  const cpuPercent = cpuPercentOf(cpuBefore, await cpuSeconds(), seconds);
  const after = await counters();
  await sleep(500);
  const waiting = Number(await inRedis('XLEN', 'clicks'));
  // After a failure, the API may skip Redis for up to 5 more seconds.
  if (test.halfway) await sleep(8000);
  const clicksSaved = (await savedClicks()) - clicksBefore;
  // A stopped API process starts counting at zero again.
  const redirects =
    name === 'api-killed' ? undefined : (await fromApi(REDIRECTS)) - redirectsBefore;

  const round = (value) => Math.round(value * 10) / 10;
  const lookups = after.hits - before.hits + after.misses - before.misses;
  const report = {
    test: name,
    links,
    targetPerSecond: rate,
    seconds,
    ...Object.fromEntries(Object.entries(result).map(([key, value]) => [key, round(value)])),
    databaseReadsPerSecond: round((after.reads - before.reads) / seconds),
    // The counters start again at zero when Redis restarts.
    ...(!test.halfway &&
      lookups > 0 && { cacheHitPercent: round((100 * (after.hits - before.hits)) / lookups) }),
    queueLengthDuringTest: Number(queueLength),
    queueLengthAtEnd: waiting,
    redirectsAnswered: redirects,
    clicksSaved,
    cpuPercent,
  };
  console.log(JSON.stringify(report, null, 2));
}

/** Goes up in steps until the answers get slow, fail, or k6 cannot send them in time. */
async function findLimit(firstRate, seconds) {
  env = { ...env, CACHE_ENABLED: 'true' };
  await up();
  const links = Number(await inPostgres('SELECT max(id) FROM links'));
  await k6(links, firstRate, 20);
  for (let rate = firstRate; ; rate += 400) {
    const cpuBefore = await cpuSeconds();
    const result = await k6(links, rate, seconds);
    const cpuPercent = cpuPercentOf(cpuBefore, await cpuSeconds(), seconds);
    const { perSecond, failed, notSent, median, p95, p99 } = result;
    const queue = Number(await inRedis('XLEN', 'clicks'));
    const row = { rate, perSecond, failed, notSent, median, p95, p99, queue, cpuPercent };
    console.log(JSON.stringify(row));
    if (p95 > 50 || (failed + notSent) / (rate * seconds) > 0.001) return;
  }
}

const [command, ...args] = process.argv.slice(2);
if (command === 'start') await start(Number(args[0] ?? 5 * STEP));
else if (command === 'test') await measure(args[0], Number(args[1] ?? 1200), Number(args[2] ?? 60));
else if (command === 'stop') await compose(['down', '--volumes']);
else console.log('Use: start [links] | test <name> [rate] [seconds] | stop');
