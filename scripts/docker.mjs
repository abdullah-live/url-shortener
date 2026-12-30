// Finds Docker. On Windows, it may be installed only inside WSL.
import { spawn, spawnSync } from 'node:child_process';

const works = (command, args) => spawnSync(command, args, { stdio: 'ignore' }).status === 0;
const docker = works('docker', ['compose', 'version']) ? ['docker'] : ['wsl', 'docker'];

/**
 * Runs Docker and waits for it. Pass settings in `env` and text for the command in `input`.
 * With `quiet`, the output is returned, and only problems are shown.
 */
export function runDocker(args, { env = {}, input = '', quiet = false } = {}) {
  const [command, ...rest] = [...docker, ...args];
  // WSL passes on only the settings that are named in WSLENV.
  const names = [process.env.WSLENV, ...Object.keys(env)].filter(Boolean).join(':');
  return new Promise((resolve, reject) => {
    const child = spawn(command, rest, {
      stdio: ['pipe', ...(quiet ? ['pipe', 'pipe'] : ['inherit', 'inherit'])],
      env: { ...process.env, ...env, WSLENV: names },
    });
    let output = '';
    let problems = '';
    child.stdout?.setEncoding('utf8').on('data', (part) => (output += part));
    child.stderr?.setEncoding('utf8').on('data', (part) => (problems += part));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0 && problems) console.error(problems);
      resolve({ ok: code === 0, output: output.trim() });
    });
    child.stdin.end(input);
  });
}
