// Starts a separate copy of the system, runs the browser test, and removes the copy with its data.
import { spawnSync } from 'node:child_process';
import { runDocker } from './docker.mjs';

const env = { HTTP_PORT: '8082', DEMO_SITES: ',', INVITE_CODES: ',' };
const compose = (...args) =>
  runDocker(['compose', '--progress', 'quiet', '-p', 'url-shortener-browser', ...args], { env });

let ok = (await compose('up', '-d', '--build', '--wait', 'web', 'worker')).ok;
if (ok) {
  const command = 'node_modules/@playwright/test/cli.js';
  ok = spawnSync('node', [command, 'test'], { stdio: 'inherit' }).status === 0;

  // The smoke test also sends broken requests. Their errors must not put IP addresses in the logs.
  const smoke = { stdio: 'inherit', env: { ...process.env, ...env } };
  ok = spawnSync('node', ['scripts/smoke.mjs'], smoke).status === 0 && ok;
  const args = ['compose', '-p', 'url-shortener-browser', 'logs', 'web', 'api', 'worker'];
  const logs = await runDocker(args, { env, quiet: true });
  const isPrivate = logs.output === '' || /remote_ip|client_ip|user-agent/i.test(logs.output);
  console.log(`${isPrivate ? 'FAIL' : 'ok  '} the logs contain no IP addresses`);
  ok = ok && logs.ok && !isPrivate;

  // Docker ends a process by force after 10 seconds. The code is then 137.
  await compose('stop', 'worker');
  const state = ['compose', '-p', 'url-shortener-browser', 'ps', '-a', '--format', '{{.ExitCode}}'];
  const { output: code } = await runDocker([...state, 'worker'], { env, quiet: true });
  console.log(`${code === '0' ? 'ok  ' : 'FAIL'} the worker stops by itself (code ${code})`);
  ok = ok && code === '0';
}
await compose('down', '--volumes');
process.exitCode = ok ? 0 : 1;
