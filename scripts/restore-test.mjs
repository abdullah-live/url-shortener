// Loses a whole database and gets it back from a backup. Uses its own copy of the system.
import { Buffer } from 'node:buffer';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { runDocker } from './docker.mjs';
import { restore } from './restore.mjs';

const PORT = 8083;
const FOLDER = 'backups-test';
const env = {
  HTTP_PORT: String(PORT),
  BACKUP_FOLDER: `./${FOLDER}`,
  DEMO_SITES: ',',
  INVITE_CODES: ',',
};
const project = ['-p', 'url-shortener-restore'];
async function compose(args, input) {
  const options = { env, input, quiet: ['exec', 'run'].includes(args[0]) };
  const result = await runDocker(['compose', '--progress', 'quiet', ...project, ...args], options);
  if (!result.ok) throw new Error(`Failed: ${args.join(' ')}`);
  return result.output;
}
/** Sent as input, because WSL would change special characters in the command. */
const sql = (text) => compose(['exec', '-T', 'postgres', 'psql', '-At'], text);

/** Connects to 127.0.0.1 directly, because not every system knows *.localhost names. */
function send(method, host, path, { body, cookie = '' } = {}) {
  const text = body ? JSON.stringify(body) : '';
  return new Promise((resolve, reject) => {
    const headers = {
      host: `${host}:${PORT}`,
      origin: `http://app.localhost:${PORT}`,
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(text),
      cookie,
    };
    const request = http.request({ host: '127.0.0.1', port: PORT, path, method, headers });
    request.on('error', reject).on('response', (response) => {
      response.resume();
      const cookies = (response.headers['set-cookie'] ?? []).map((text) => text.split(';')[0]);
      response.on('end', () =>
        resolve({ status: response.statusCode, cookie: cookies.join('; ') }),
      );
    });
    request.end(text);
  });
}
const password = 'green lamp river seven';
const app = (method, path, body, cookie) => send(method, 'app.localhost', path, { body, cookie });
const open = async (code) => (await send('GET', 'go.localhost', `/${code}`)).status;
const login = async (name) =>
  (await app('POST', '/api/auth/login', { email: `${name}@example.com`, password })).status;

async function register(name) {
  const account = { email: `${name}@example.com`, password };
  const { status, cookie } = await app('POST', '/api/auth/register', account);
  if (status !== 201) throw new Error(`Sign-up gave ${status}`);
  return cookie;
}
async function createLink(cookie, customName) {
  const link = { destination: 'https://example.com/', customName };
  const { status } = await app('POST', '/api/links', link, cookie);
  if (status !== 201) throw new Error(`Creating a link gave ${status}`);
}
let failed = 0;
function expect(name, actual, wanted) {
  const ok = String(actual) === String(wanted);
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (${actual}, not ${wanted})`}`);
}

// Never delete a folder that this test did not make.
if (existsSync(FOLDER)) throw new Error(`Please check and remove the folder ${FOLDER} first`);

/** On Windows, the port opens a moment after the container starts. */
async function waitForPort() {
  for (let i = 0; i < 40 && !(await open('any-link').catch(() => 0)); i += 1) await sleep(500);
}
async function restoreAndWait(file) {
  if (!(await restore(file, { project, env }))) throw new Error('The restore failed');
  await waitForPort();
}

try {
  await compose(['up', '-d', '--build', '--wait', 'web', 'worker', 'backup']);
  await waitForPort();
  const dumps = () => readdirSync(FOLDER).filter((name) => name.endsWith('.dump'));
  expect('the first backup is made at once', dumps().length, 1);

  // Not in the test folder, because drives of Windows have no Linux permissions. "-v /backups" is
  // an empty folder inside Docker instead, which is removed with the container.
  const permissions = `
    set -e
    cd /backups
    echo old > old.dump
    echo old > deleted-users.csv
    chmod 755 .
    chmod 644 old.dump deleted-users.csv
    sh /backup.sh now > /dev/null < /dev/null
    [ "$(ls *.dump | wc -l)" = 2 ]
    stat -c '%a %u:%g' . * | sort -u
    stat -c '%u:%g' /backup.sh`;
  const run = ['run', '--rm', '-T', '--no-deps', '--entrypoint', 'sh', '-v', '/backups', 'backup'];
  const [files, dir, owner] = (await compose(run, permissions)).split('\n');
  expect('only the owner can read the backups', `${files}, ${dir}`, `600 ${owner}, 700 ${owner}`);

  const maria = await register('maria');
  const tom = await register('tom');
  await createLink(maria, 'maria-link');
  await createLink(tom, 'tom-link');
  expect('a link works', await open('maria-link'), 302);
  const clicks = "SELECT coalesce(sum(clicks), 0) FROM link_daily_stats WHERE dimension = 'total'";
  for (let i = 0; i < 20 && (await sql(clicks)) !== '1'; i += 1) {
    await sleep(500);
  }
  await compose(['exec', '-T', 'backup', 'sh', '/backup.sh', 'now']);
  const file = dumps().sort().at(-1);

  // After the backup: Tom deletes the account, and Maria adds a link.
  expect(
    'Tom deletes the account',
    (await app('DELETE', '/api/me', { password }, tom)).status,
    204,
  );
  await createLink(maria, 'later-link');
  await compose(['exec', '-T', 'backup', 'sh', '/backup.sh', 'deleted']);

  await compose(['down', '--volumes']);
  console.log('     All data is gone now, except the backup folder.');
  await restoreAndWait(file);

  expect('Maria can sign in', await login('maria'), 200);
  expect('the old session has ended', (await app('GET', '/api/me', undefined, maria)).status, 401);
  expect('the link works again', await open('maria-link'), 302);
  expect('a link from after the backup is lost', await open('later-link'), 404);
  expect('Tom cannot sign in', await login('tom'), 401);
  expect('the link of Tom stays closed', await open('tom-link'), 410);
  expect(
    'the email of Tom is gone',
    await sql("SELECT count(*) FROM users WHERE email LIKE 'tom%'"),
    0,
  );
  expect('the click is still counted', Number(await sql(clicks)) >= 1, true);
  await createLink(
    (await app('POST', '/api/auth/login', { email: 'maria@example.com', password })).cookie,
    'new-link',
  );
  expect('new links work', await open('new-link'), 302);

  // Now the current database still exists, and Maria deletes the account just before.
  const again = await app('POST', '/api/auth/login', { email: 'maria@example.com', password });
  await app('DELETE', '/api/me', { password }, again.cookie);
  await restoreAndWait(file);
  expect('a second restore works, and Maria stays deleted', await open('maria-link'), 410);
  expect('Maria cannot sign in', await login('maria'), 401);
  const old = "SELECT count(*) FROM pg_database WHERE datname LIKE '%_before_%'";
  expect('the databases from before are kept', await sql(old), 2);
} catch (error) {
  console.error(error.message);
  failed += 1;
} finally {
  await compose(['down', '--volumes']);
  rmSync(FOLDER, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
