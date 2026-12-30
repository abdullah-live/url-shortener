// Puts a backup back: npm run restore -- <file>. Without a file, it shows the backups.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runDocker } from './docker.mjs';

/** The restore test uses its own `project` with its own `env`. */
export async function restore(file, { project = [], env = {} } = {}) {
  const steps = [
    // Nobody may write while the database is replaced.
    ['stop', 'web', 'api', 'worker', 'backup'],
    ['up', '-d', '--wait', 'postgres', 'redis'],
    ['run', '--rm', '--no-deps', 'backup', 'restore', file],
    // Redis still knows links and clicks that the restored database does not have.
    ['exec', '-T', 'redis', 'sh', '-c', 'until redis-cli -e FLUSHALL; do sleep 1; done'],
    ['up', '-d', '--wait', 'web', 'worker', 'backup'],
  ];
  for (const step of steps) {
    const args = ['compose', '--progress', 'quiet', ...project, ...step];
    if (!(await runDocker(args, { env })).ok) {
      console.error(`Stopped at: ${step.join(' ')}. Read the error above, then try again.`);
      return false;
    }
  }
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (file && existsSync(join('backups', file))) {
    process.exitCode = (await restore(file)) ? 0 : 1;
  } else {
    const files = existsSync('backups') ? readdirSync('backups') : [];
    console.log('Use: npm run restore -- <file>\nBackups:');
    console.log(files.filter((name) => name.endsWith('.dump')).join('\n') || 'none');
    process.exitCode = file ? 1 : 0;
  }
}
